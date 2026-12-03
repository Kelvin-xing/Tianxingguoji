import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { Client } from 'pg'
import { completePasswordReset, requestPasswordReset } from '../../modules/identity/infrastructure/password-reset.ts'
import { closeAuthPoolForTests } from '../../modules/identity/infrastructure/postgresql-client.ts'
import { ONE_ROLE_CANONICAL_ROLE,verifyCommittedOneRoleBaseline } from '../../scripts/db/generate-one-role-baseline.ts'
import { createOneRoleBaselineClientConfig,executeOneRoleBaselineRun } from '../../scripts/db/run-one-role-baseline.ts'
import { NEON_TEST_PRINCIPALS } from '../../scripts/db/neon-test-synthetic-fixture.ts'
import { seedNeonTestRelease1 } from '../../scripts/db/seed-neon-test-release1.ts'
import {inspectWithNewClient,localTarget,waitForPostgres,readLoopbackPort,runDocker} from './internal-email-pg-helpers.ts'
import {InternalEmailService,deriveInternalEmailVerifier} from '../../modules/identity/application/internal-email.ts'
import {PostgresqlInternalEmailRepository} from '../../modules/identity/infrastructure/postgresql-internal-email-repository.ts'
import type {sendPasswordEmail} from '../../modules/email/server.ts'
const POSTGRES_IMAGE='postgres:17.10-alpine3.24'
test('password reset expiry, rotation, replay, quotas and session invalidation on PostgreSQL 17',async()=>{
  const suffix = `${process.pid}-${randomBytes(6).toString('hex')}`
  const containerName = `tianxing-internal-email-pg17-${suffix}`
  const bootstrapPassword = randomBytes(32).toString('hex')
  const applicationPassword = randomBytes(32).toString('hex')
  let started = false
  
  
  


  try {
    await runDocker(['image', 'inspect', POSTGRES_IMAGE], 'postgres_image_missing')
    await runDocker([
      'run', '--rm', '--detach', '--pull=never', '--name', containerName,
      '--tmpfs', '/var/lib/postgresql/data:rw,noexec,nosuid,size=512m',
      '--env', 'POSTGRES_DB=postgres', '--env', 'POSTGRES_USER=postgres',
      '--env', 'POSTGRES_PASSWORD', '--publish', '127.0.0.1::5432', POSTGRES_IMAGE,
    ], 'postgres_container_start', undefined, { ...process.env, POSTGRES_PASSWORD: bootstrapPassword })
    started = true
    await waitForPostgres(containerName)
    await runDocker([
      'exec', '--interactive', containerName, 'psql', '--set=ON_ERROR_STOP=1',
      '--username=postgres', '--dbname=postgres',
    ], 'postgres_database_bootstrap', [
      `CREATE ROLE ${ONE_ROLE_CANONICAL_ROLE} WITH LOGIN PASSWORD '${applicationPassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;`,
      `CREATE DATABASE tianxing OWNER ${ONE_ROLE_CANONICAL_ROLE};`,
      '',
    ].join('\n'))

    const port = readLoopbackPort((await runDocker(['port', containerName, '5432/tcp'], 'postgres_port_inspection')).stdout)
    const target = localTarget(port, applicationPassword)
    const build = await verifyCommittedOneRoleBaseline()
    const baseline = await executeOneRoleBaselineRun({
      mode: 'apply', target, build,
      dependencies: {
        inspect: () => inspectWithNewClient(target),
        openExecutionConnection: async () => {
          const client = new Client(createOneRoleBaselineClientConfig(target))
          await client.connect()
          return Object.freeze({ client, close: () => client.end() })
        },
      },
    })
    assert.equal(baseline.status, 'pass')
    assert.equal((await seedNeonTestRelease1(target, 'apply')).status, 'pass')


    Object.assign(process.env,{PASSWORD_RESET_HMAC_KEY:randomBytes(32).toString('hex'),APP_ENV:'development',NODE_ENV:'development',APP_RUNTIME_MODE:'local-synthetic',AUTH_MODE:'internal-email',LOCAL_SYNTHETIC_DEPENDENCY_TIMEOUT_MS:'5000',LOCAL_SYNTHETIC_DATABASE_URL:target.connectionString});
    const who=NEON_TEST_PRINCIPALS.find(p=>p.role==='admin')!;
    const admin=new Client({host:'127.0.0.1',port,user:'postgres',database:'tianxing',password:bootstrapPassword});
    await admin.connect()
    try {
      const salt=randomBytes(32);
      await admin.query("INSERT INTO identity_internal_credentials(user_id,verifier_version,password_salt,password_verifier) VALUES($1,'scrypt-v1',$2,$3)",[who.userId,salt,await deriveInternalEmailVerifier(Buffer.from("synthetic previous"),salt)]);
      const tokens:string[]=[];let changed=0;
      const deliver:typeof sendPasswordEmail=async (_s,k,t)=>{if(k==='password_reset')tokens.push(t!);else changed++};
      const request=(email:string,ip='127.0.0.1')=>requestPasswordReset(email,ip,deliver);
      const complete=(t:string)=>completePasswordReset(t,'synthetic password','synthetic password',deliver);
      await request('absent@synthetic.invalid');
      assert.equal(tokens.length,0);
      await admin.query("UPDATE identity_internal_credentials SET status='revoked' WHERE user_id=$1",[who.userId]);
      await request(who.email);
      assert.equal(tokens.length,0);
      await admin.query("UPDATE identity_internal_credentials SET status='active' WHERE user_id=$1",[who.userId]);
      await request(who.email);await request(who.email);await request(who.email);
      assert.equal(tokens.length,2);
      assert.equal(await complete(tokens[0]!), 'invalid_link');
      await admin.query("UPDATE identity_password_resets SET expires_at=clock_timestamp()-interval '1 second'");
      assert.equal(await complete(tokens[1]!), 'invalid_link');
      await admin.query("UPDATE identity_password_reset_events SET occurred_at=clock_timestamp()-interval '2 hours'");
      for(let n=0;n<20;n++)await request('absent'+n+'@synthetic.invalid','127.0.0.2');
      await request(who.email,'127.0.0.2');assert.equal(tokens.length,2);
      await request(who.email);
      const auth = new InternalEmailService({repository:new PostgresqlInternalEmailRepository(),email:{async sendInvitation(){throw Error('unused')}}});
      const session=await auth.createSession({email:who.email,password:'synthetic previous'});
      await auth.requireSession({cookieSecret:session.cookieSecret,sensitiveAction:false});
      const before=await admin.query('SELECT session_version FROM identity_users WHERE id=$1',[who.userId]);
      assert.equal(await complete(tokens[2]!), 'success');
      assert.equal(await complete(tokens[2]!), 'invalid_link');assert.equal(changed,1);
      await assert.rejects(auth.requireSession({cookieSecret:session.cookieSecret,sensitiveAction:false}));
      await assert.rejects(auth.createSession({email:who.email,password:'synthetic previous'}));
      await auth.createSession({email:who.email,password:'synthetic password'});
      const after=await admin.query('SELECT session_version FROM identity_users WHERE id=$1',[who.userId]);
      assert.equal(Number(after.rows[0].session_version),Number(before.rows[0].session_version)+1);
    } finally {await admin.end()}
  } finally {
    await closeAuthPoolForTests()
    if(started)await runDocker(['rm','--force','--volumes',containerName],'cleanup')
  }
})

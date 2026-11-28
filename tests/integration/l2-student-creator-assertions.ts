import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {Client} from "pg";
import {buildAccessContext,workspaceCapabilitiesForRole, type RequestAccessActor} from "../../modules/access/public.ts";
import type {TenantTransactionRunner} from "../../modules/shared/server.ts";
import {StudentCreateService} from "../../modules/crm/application/student-create-service.ts";
import {PostgresqlStudentCreateRepository} from "../../modules/crm/infrastructure/postgresql-student-create-repository.ts";
import {PostgresqlStudentReadRepository} from "../../modules/crm/infrastructure/postgresql-read-repository.ts";
import {PostgresqlCrmCaseIntakeOwner} from "../../modules/crm/infrastructure/postgresql-case-intake-owner.ts";
import {PostgresqlAccessCaseIntakeOwner} from "../../modules/access/infrastructure/postgresql-case-intake-owner.ts";
import {PostgresqlCaseIntakeRepository} from "../../modules/cases/infrastructure/postgresql-case-intake-repository.ts";
import {CaseIntakeService,CaseIntakeOptionsCoordinator} from "../../modules/cases/application/intake-service.ts";
import {NEON_TEST_ORGANIZATION,NEON_TEST_PRINCIPALS} from "../../scripts/db/neon-test-synthetic-fixture.ts";

export async function assertL2StudentCreator(client:Client,runner:TenantTransactionRunner) {
  const org=NEON_TEST_ORGANIZATION.id;
  const l2=NEON_TEST_PRINCIPALS[3]!,l1=NEON_TEST_PRINCIPALS[1]!,l3=NEON_TEST_PRINCIPALS[4]!;
  const actor=(person:typeof l2,role:"l1"|"l2"|"l3"):RequestAccessActor=>({
    organizationId:org,userId:person.userId,roles:[role],workspaceCapabilities:workspaceCapabilitiesForRole(role),
    trialPrincipal:{organizationId:org,userId:person.userId,level:role,categories:role==='l2'?['international_school']:[],active:true,recordVersion:1},
  });
  const create=new StudentCreateService(new PostgresqlStudentCreateRepository(runner));
  const reads=new PostgresqlStudentReadRepository(runner),intake=new PostgresqlCrmCaseIntakeOwner(runner);
  const command=()=>({student:{displayName:`合成建档测试 ${randomUUID()}`,dateOfBirth:null,gender:null,contactEmail:null,contactPhone:null},
    primaryGuardian:{kind:'new' as const,displayName:`合成监护人 ${randomUUID()}`,dateOfBirth:null,gender:null,
      email:`${randomUUID()}@synthetic.invalid`,phone:null,relationshipType:'father' as const,relationshipDescription:null,
      isLegalGuardian:true,isEmergencyContact:false,isBillingContact:false,notificationConsent:false},requestId:randomUUID(),idempotencyKey:randomUUID()});
  await client.query('SAVEPOINT creator_assertions');
  try {
    const input={actor:actor(l2,'l2'),command:command()};
    const created=await create.create(input);
    assert.deepEqual(await create.create(input),created,'same transaction receipt is replayable');
    assert.equal((await client.query('SELECT created_by_user_id FROM crm_students WHERE id=$1',[created.student.id])).rows[0].created_by_user_id,l2.userId);
    const context={organizationId:org,actorUserId:l2.userId};
    assert.ok((await reads.listStudents(context)).some(s=>s.id===created.student.id));
    assert.ok(await reads.findStudent({...context,studentId:created.student.id}));
    assert.ok((await intake.listStudents({...context,businessCategory:'international_school',query:null})).some(s=>s.id===created.student.id));
    assert.deepEqual(await intake.listStudents({...context,businessCategory:'local_school',query:null}),[],'own creation never grants another case category');
    const access=new PostgresqlAccessCaseIntakeOwner(runner);
    const cases=new CaseIntakeService(new PostgresqlCaseIntakeRepository(runner,intake,access),new CaseIntakeOptionsCoordinator(intake,access));
    const caseActor=buildAccessContext({organizationId:org,userId:l2.userId,membershipId:l2.membershipId,roles:['l2'],
      membershipRecordVersion:1,roleBindingRecordVersions:[1],trialPrincipal:actor(l2,'l2').trialPrincipal});
    const binding=(await client.query("SELECT id FROM access_role_bindings WHERE user_id=$1 AND role='l2' AND status='active'",[l2.userId])).rows[0].id;
    const caseCommand={studentId:created.student.id,primaryAdvisorRoleBindingId:binding,businessCategory:'international_school' as const,
      signedAt:new Date().toISOString(),referralSourceId:null,intakeYear:2098,admissionType:'entry' as const,requestId:randomUUID(),idempotencyKey:randomUUID()};
    await assert.rejects(cases.createCase({actor:caseActor,command:{...caseCommand,businessCategory:'local_school'}}),
      e=>e instanceof Error&&'code'in e&&e.code==='CASE_INTAKE_FORBIDDEN');
    await cases.createCase({actor:caseActor,command:caseCommand});
    assert.equal((await reads.listStudents(context)).filter(s=>s.id===created.student.id).length,1,'category and creator union has one student');
    assert.ok((await reads.listStudents({organizationId:org,actorUserId:l1.userId})).some(s=>s.id===created.student.id));
    assert.deepEqual(await reads.listStudents({organizationId:org,actorUserId:l3.userId}),[]);
    await assert.rejects(create.create({actor:actor(l3,'l3'),command:command()}),e=>e instanceof Error&&'code'in e&&e.code==='STUDENT_CREATE_FORBIDDEN');
    await create.create({actor:actor(l1,'l1'),command:command()});
    await client.query('SAVEPOINT creator_tamper');
    await assert.rejects(client.query('UPDATE crm_students SET created_by_user_id=$2 WHERE id=$1',[created.student.id,l1.userId]));
    await client.query('ROLLBACK TO SAVEPOINT creator_tamper');
    await client.query('RELEASE SAVEPOINT creator_tamper');
    process.stdout.write(JSON.stringify({l2_creator:'pass',own_read:'pass',category_restriction:'pass',l1_create:'pass',l3_denied:'pass',immutable_creator:'pass'})+'\n');
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT creator_assertions');
    await client.query('RELEASE SAVEPOINT creator_assertions');
  }
}

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Client } from "pg";
import { verifyCommittedOneRoleBaseline } from "../../scripts/db/generate-one-role-baseline.ts";
import { executeOneRoleBaselineRun, inspectOneRoleBaselineDatabase } from "../../scripts/db/run-one-role-baseline.ts";
import { seedNeonTestRelease1 } from "../../scripts/db/seed-neon-test-release1.ts";
import { NEON_TEST_ORGANIZATION, NEON_TEST_PRINCIPALS, NEON_TEST_STUDENTS, NEON_TEST_MANIFEST_ID } from "../../scripts/db/neon-test-synthetic-fixture.ts";
import { DIRECTORY_CAMPUS_FIELDS } from "../../modules/schools/domain/directory-structure.ts";
import { DirectoryStructureStore } from "../../modules/schools/infrastructure/directory-structure-store.ts";

const migration = new URL("../../db/migrations/202611150010_076_expand_school_directory_structure.sql", import.meta.url);
function docker(args: string[], input?: string) {
  const r = spawnSync("docker", args, { input, encoding: "utf8", timeout: 60_000 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test("directory constraints, preserved archives and current pins and reversible PostgreSQL 17 migration", { timeout: 180_000 }, async t => {
  const name = `school-directory-${randomUUID()}`;
  let admin: Client | undefined;
  let application: Client | undefined;
  const up = await readFile(migration, "utf8");
  // Test-only reversal in a disposable synthetic database, never an installer.
  const down = `DROP TABLE schools_directory_history;
    DROP TABLE schools_directory_field_modes;
    DROP TABLE schools_directory_campuses;
    DROP TABLE schools_directory_schools;
    DROP FUNCTION schools_directory_check_shape();
    DROP FUNCTION schools_directory_mode_guard();
    DROP FUNCTION schools_directory_write_guard();
    DROP FUNCTION schools_directory_no_delete();
    DROP FUNCTION schools_directory_history_guard();
    DROP FUNCTION schools_directory_valid_fields(jsonb,text[]);`;
  try {
    docker(["run", "--detach", "--pull=never", "--name", name, "--tmpfs", "/var/lib/postgresql/data:rw,size=512m",
      "--env", "POSTGRES_HOST_AUTH_METHOD=trust", "--publish", "127.0.0.1::5432", "postgres:17.10-alpine3.24"]);
    for (let i = 0; i < 60; i++) {
      const probe = spawnSync("docker", ["exec", name, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"], { stdio: "ignore" });
      if (probe.status === 0) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    docker(["exec", "-i", name, "psql", "-v", "ON_ERROR_STOP=1", "-U", "postgres"],
      "CREATE ROLE tianxing_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS; CREATE DATABASE tianxing OWNER tianxing_app;");
    const match = docker(["port", name, "5432/tcp"]).match(/^127\.0\.0\.1:(\d+)$/);
    assert.ok(match);
    const port = Number(match[1]);
    const target = { connectionString: `postgresql://tianxing_app@127.0.0.1:${port}/tianxing`, host: "127.0.0.1",
      port, database: "tianxing" as const, user: "tianxing_app" as const, ssl: false as const };
    application = new Client({ connectionString: target.connectionString });
    await application.connect();
    const baseline = await verifyCommittedOneRoleBaseline();
    await executeOneRoleBaselineRun({ mode: "apply", target, build: baseline, dependencies: {
      inspect: async () => {
        const c = new Client({ connectionString: target.connectionString });
        await c.connect();
        try { return await inspectOneRoleBaselineDatabase(c); } finally { await c.end(); }
      },
      openExecutionConnection: async () => {
        const c = new Client({ connectionString: target.connectionString });
        await c.connect(); return { client: c, close: () => c.end() };
      },
    } });
    assert.equal((await seedNeonTestRelease1(target, "apply")).status, "pass");
    admin = new Client({ host: "127.0.0.1", port, database: "tianxing", user: "postgres" });
    await admin.connect();
    const client = admin;
    const legacy = async () => (await client.query("SELECT to_regclass('public.schools_snapshot_records') AS old_table")).rows[0].old_table;
    assert.equal(await legacy(), null); // v72: current baseline retires old data; historical 076 check below remains.

    const legacyCase = randomUUID(), pinnedSchool = randomUUID();
    const advisor = NEON_TEST_PRINCIPALS[2]!;
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.organization_id',$1,true),set_config('app.actor_user_id',$2,true)",
      [NEON_TEST_ORGANIZATION.id, advisor.userId]);
    await client.query(`INSERT INTO cases_service_cases
      (id,organization_id,student_id,case_number,application_type,intake_year,admission_type,
       primary_role_binding_id,primary_membership_id,primary_user_id,primary_role,stage,
       workflow_status,record_version,current_primary_advisor_assignment_id,business_category)
      VALUES ($1,$2,$3,$4,'k12',2090,'transfer',$5,$6,$7,'advisor','signed','active',1,$8,'local_school')`,
    [legacyCase,NEON_TEST_ORGANIZATION.id,NEON_TEST_STUDENTS[0]!.id,`DIRECTORY-${legacyCase}`,
      advisor.roleBindingId,advisor.membershipId,advisor.userId,randomUUID()]);
    await client.query(`INSERT INTO cases_primary_advisor_assignments
      (id,organization_id,service_case_id,advisor_role_binding_id,membership_id,advisor_user_id,advisor_role,starts_at,assignment_reason)
      SELECT current_primary_advisor_assignment_id,organization_id,id,primary_role_binding_id,primary_membership_id,
      primary_user_id,'advisor',created_at,'synthetic_directory_pin' FROM cases_service_cases WHERE id=$1`, [legacyCase]);
    const pinStore = new DirectoryStructureStore(client);
    await pinStore.context({ organizationId: NEON_TEST_ORGANIZATION.id, actorId: advisor.userId,
      source: { kind: "synthetic-manual" }, occurredAt: new Date().toISOString() });
    await pinStore.create({ id: pinnedSchool, campusId: randomUUID(), organizationId: NEON_TEST_ORGANIZATION.id,
      edbNumber: null, origin: "manual", campusOrigin: "manual", fields: { school_name_zh: "合成固定学校" },
      campusFields: {}, sharedFields: [...DIRECTORY_CAMPUS_FIELDS] });
    const pinned = (await client.query("SELECT * FROM schools_directory_reference_options() WHERE school_id=$1", [pinnedSchool])).rows[0];
    assert.ok(pinned);
    await client.query("SELECT cases_capture_directory_references($1::jsonb)", [JSON.stringify([{
      school_id: pinned.school_id, pinned_resolved_revision_id: pinned.id, pinned_resolution_sha256: pinned.resolution_sha256,
    }])]);
    await client.query(`INSERT INTO cases_school_targets
      (id,organization_id,service_case_id,school_id,intake_year,admission_type,state,pinned_resolved_revision_id,pinned_resolution_sha256)
      VALUES($1,$2,$3,$4,2090,'transfer','candidate',$5,$6)`,
    [randomUUID(),NEON_TEST_ORGANIZATION.id,legacyCase,pinned.school_id,pinned.id,pinned.resolution_sha256]);
    await client.query(`INSERT INTO cases_assessments(id,organization_id,service_case_id,manifest_id,status,record_version)
      VALUES($1,$2,$3,$4,'draft',1)`,[randomUUID(),NEON_TEST_ORGANIZATION.id,legacyCase,NEON_TEST_MANIFEST_ID]);
    const advanced = await client.query("SELECT * FROM cases_advance_new_service_case($1,'advisor',$2,transaction_timestamp())",[legacyCase,randomUUID()]);
    assert.equal(advanced.rows[0].decision,"allowed");
    await client.query("COMMIT");
    assert.equal((await client.query("SELECT count(*)::int n FROM cases_school_targets WHERE pinned_resolved_revision_id IS NOT NULL")).rows[0].n, 1);
    const legacyBefore = await legacy();
    const pinnedBefore = (await client.query("SELECT * FROM schools_directory_references WHERE id=$1", [pinned.id])).rows[0];
    const targetsBefore = (await client.query("SELECT * FROM cases_school_targets ORDER BY id")).rows;
    assert.equal((await client.query("SELECT count(*)::int n FROM schools_directory_schools")).rows[0].n, 1);
    const org = NEON_TEST_ORGANIZATION.id;
    const actor = NEON_TEST_PRINCIPALS[0]!.userId;
    const school = randomUUID(), campus = randomUUID(), otherCampus = randomUUID();
    const context = async () => new DirectoryStructureStore(client).context({ organizationId: org, actorId: actor,
      source: { kind: "synthetic-manual" }, occurredAt: "2026-11-15T12:00:00Z" });
    const tx = async (fn: (store: DirectoryStructureStore) => Promise<void>) => {
      await client.query("BEGIN");
      try { await context(); await fn(new DirectoryStructureStore(client)); await client.query("COMMIT"); }
      catch (error) { await client.query("ROLLBACK"); throw error; }
    };
    const schoolVersion = async () => Number((await client.query("SELECT record_version FROM schools_directory_schools WHERE id=$1", [school])).rows[0].record_version);
    const campusVersion = async () => Number((await client.query("SELECT record_version FROM schools_directory_campuses WHERE id=$1", [campus])).rows[0].record_version);
    const create = (id: string, cid: string, fields: object, edb: string | null = null, origin: "edb" | "manual" = "manual") => tx(async store => {
      await store.create({ id, campusId: cid, organizationId: org, edbNumber: edb, origin, campusOrigin: origin,
        fields: fields as Record<string, string>, campusFields: { phone: "111", address: "合成地址" }, sharedFields: [...DIRECTORY_CAMPUS_FIELDS] });
    });
    await t.test("rejects both names empty and accepts unknown EDB with one name", async () => {
      await assert.rejects(create(randomUUID(), randomUUID(), { school_name_zh: null, school_name_en: " " }));
      await create(school, campus, { school_name_zh: "合成学校", school_name_en: null });
      assert.equal((await client.query("SELECT edb_number FROM schools_directory_schools WHERE id=$1", [school])).rows[0].edb_number, null);
    });
    await t.test("EDB six digits are unique, and campuses never create a school", async () => {
      await create(randomUUID(), randomUUID(), { school_name_en: "Synthetic EDB" }, "123456", "edb");
      await assert.rejects(create(randomUUID(), randomUUID(), { school_name_en: "Duplicate" }, "123456", "edb"));
      await assert.rejects(create(randomUUID(), randomUUID(), { school_name_en: "Bad" }, "123", "edb"));
      await tx(async store => store.addCampus({ id: otherCampus, schoolId: school, organizationId: org,
        origin: "manual", fields: { phone: "111", address: "合成地址" } }));
      assert.equal((await client.query("SELECT count(*)::int n FROM schools_directory_schools")).rows[0].n, 3);
    });
    await t.test("shared change affects all campuses, split isolates fields and retains raw evidence", async () => {
      await tx(async store => store.setSharedField(school, "phone", "222", await schoolVersion()));
      assert.deepEqual((await client.query("SELECT fields->>'phone' value FROM schools_directory_campuses WHERE school_id=$1", [school])).rows.map(r => r.value), ["222", "222"]);
      await assert.rejects(tx(async store => store.setCampusField(campus, "phone", "333", await campusVersion())));
      await tx(async store => {
        await store.splitField(school, "phone", await schoolVersion());
        await store.setCampusField(campus, "phone", "333", await campusVersion());
      });
      assert.equal((await client.query("SELECT fields->>'phone' v FROM schools_directory_campuses WHERE id=$1", [otherCampus])).rows[0].v, "222");
      await tx(async store => {
        await store.splitField(school, "official_website", await schoolVersion());
        await store.setCampusField(campus, "official_website", "http://www.synthetic.invalid/", await campusVersion());
      });
      assert.equal((await client.query("SELECT fields->>'official_website' v FROM schools_directory_campuses WHERE id=$1", [campus])).rows[0].v, "http://www.synthetic.invalid/");
    });
    await t.test("shared restore updates only the common field across campuses", async () => {
      await tx(async store => store.setSharedField(school,"fax","synthetic-fax",await schoolVersion()));
      const h = (await client.query("SELECT id FROM schools_directory_history WHERE campus_id=$1 AND field_key='fax' ORDER BY id DESC LIMIT 1",[campus])).rows[0].id;
      await tx(async store => store.restoreField(h,await campusVersion(),await schoolVersion()));
      const values=(await client.query("SELECT fields->'fax' v,fields->>'address' address FROM schools_directory_campuses WHERE school_id=$1",[school])).rows;
      assert.ok(values.every(r=>r.v===null && r.address==="合成地址"));
    });
    await t.test("field ownership rejects misplaced fields and a school cannot commit without a campus", async () => {
      await assert.rejects(create(randomUUID(),randomUUID(),{school_name_en:"Synthetic",phone:"wrong scope"}));
      await assert.rejects(tx(async () => {await client.query(`INSERT INTO schools_directory_schools
        (id,organization_id,edb_number,origin,fields) VALUES ($1,$2,NULL,'manual','{"school_name_en":"No campus"}')`,[randomUUID(),org]);}));
      await assert.rejects(tx(async store=>store.setSchoolField(school,"is_sen","unknown",await schoolVersion())));
    });
    await t.test("field restore changes only selected value, versions and complete immutable history", async () => {
      const h = (await client.query(`SELECT id FROM schools_directory_history WHERE campus_id=$1 AND field_key='phone' AND new_value='"333"'::jsonb`, [campus])).rows[0].id;
      await tx(async store => store.restoreField(h, await campusVersion()));
      const row = (await client.query("SELECT fields FROM schools_directory_campuses WHERE id=$1", [campus])).rows[0];
      assert.equal(row.fields.phone, "222"); assert.equal(row.fields.address, "合成地址");
      assert.equal(row.fields.official_website, "http://www.synthetic.invalid/");
      await assert.rejects(tx(async store => store.setSchoolField(school, "school_level", "secondary", 1)));
      const history = (await client.query("SELECT * FROM schools_directory_history WHERE campus_id=$1 AND field_key='phone' ORDER BY id DESC LIMIT 1", [campus])).rows[0];
      assert.equal(history.actor_user_id, actor); assert.equal(history.old_value, "333"); assert.equal(history.new_value, "222");
      assert.ok(history.occurred_at); assert.ok(history.record_version); assert.ok(history.source);
      await assert.rejects(client.query("DELETE FROM schools_directory_history WHERE id=$1", [h]));
    });
    await t.test("unknown values and closed information do not touch any legacy reference", async () => {
      await tx(async store => store.setSchoolField(school, "is_sen", null, await schoolVersion()));
      await tx(async () => { await client.query("UPDATE schools_directory_schools SET is_closed=true,record_version=record_version+1 WHERE id=$1", [school]); });
      assert.equal((await client.query("SELECT is_closed FROM schools_directory_schools WHERE id=$1", [school])).rows[0].is_closed, true);
      assert.equal(await legacy(), legacyBefore);
      const closeHistory=(await client.query("SELECT id FROM schools_directory_history WHERE school_id=$1 AND field_key='is_closed' AND new_value='true'::jsonb",[school])).rows[0].id;
      await tx(async store=>store.restoreField(closeHistory,await schoolVersion()));
      assert.equal((await client.query("SELECT is_closed FROM schools_directory_schools WHERE id=$1",[school])).rows[0].is_closed,null);
      await assert.rejects(tx(async store => store.setCampusField(campus, "phone", true, await campusVersion())));
    });
    await t.test("audit failure rolls back the field mutation and cross-organization context is rejected", async () => {
      const before=(await client.query("SELECT fields,record_version FROM schools_directory_schools WHERE id=$1",[school])).rows[0];
      await assert.rejects(tx(async store=>{
        await store.context({organizationId:org,actorId:actor,source:[],occurredAt:"2026-11-15T12:00:00Z"});
        await store.setSchoolField(school,"school_level","synthetic-change",Number(before.record_version));
      }));
      await assert.rejects(tx(async store=>{
        await store.context({organizationId:randomUUID(),actorId:actor,source:{kind:"synthetic"},occurredAt:"2026-11-15T12:00:00Z"});
        await store.setSchoolField(school,"school_level","wrong-organization",Number(before.record_version));
      }));
      assert.deepEqual((await client.query("SELECT fields,record_version FROM schools_directory_schools WHERE id=$1",[school])).rows[0],before);
    });
    await t.test("deleting manual campus keeps history, rejects EDB and last campus", async () => {
      const n = Number((await client.query("SELECT count(*) n FROM schools_directory_history WHERE campus_id=$1", [campus])).rows[0].n);
      await tx(async store => store.deleteCampus(campus, await campusVersion()));
      assert.ok(Number((await client.query("SELECT count(*) n FROM schools_directory_history WHERE campus_id=$1", [campus])).rows[0].n) > n);
      await assert.rejects(tx(async store => store.deleteCampus(otherCampus, Number((await client.query("SELECT record_version FROM schools_directory_campuses WHERE id=$1",[otherCampus])).rows[0].record_version))));
      const edbCampus = (await client.query("SELECT id,record_version FROM schools_directory_campuses WHERE origin='edb'")).rows[0];
      await assert.rejects(tx(async store => store.deleteCampus(edbCampus.id, Number(edbCampus.record_version))));
      await assert.rejects(client.query("DELETE FROM schools_directory_campuses WHERE id=$1", [campus]));
    });
    await t.test("concurrent deletes cannot remove both remaining manual campuses", async () => {
      const id=randomUUID(),a=randomUUID(),b=randomUUID();
      await create(id,a,{school_name_en:"Concurrent synthetic"});
      await tx(async store=>store.addCampus({id:b,schoolId:id,organizationId:org,origin:"manual",fields:{phone:"111",address:"合成地址"}}));
      const attempt=async (cid:string)=>{
        const c=new Client({host:"127.0.0.1",port,database:"tianxing",user:"postgres"});await c.connect();
        try {await c.query("BEGIN");const store=new DirectoryStructureStore(c);
          await store.context({organizationId:org,actorId:actor,source:{kind:"synthetic-manual"},occurredAt:"2026-11-15T12:00:00Z"});
          await store.deleteCampus(cid,1);await c.query("COMMIT");
        } catch(e){await c.query("ROLLBACK");throw e;} finally {await c.end();}
      };
      const outcomes=await Promise.allSettled([attempt(a),attempt(b)]);
      assert.equal(outcomes.filter(x=>x.status==="fulfilled").length,1);
      assert.equal(outcomes.filter(x=>x.status==="rejected").length,1);
      assert.equal((await client.query("SELECT count(*)::int n FROM schools_directory_campuses WHERE school_id=$1 AND deleted_at IS NULL",[id])).rows[0].n,1);
    });
    await t.test("missing actor context is denied and forced RLS hides owner rows without widening grants", async () => {
      await assert.rejects(client.query("UPDATE schools_directory_schools SET record_version=record_version+1 WHERE id=$1", [school]));
      // The canonical baseline makes this role the table owner. FORCE RLS with
      // the new maintenance policy still exposes no rows without actor context.
      assert.equal((await application!.query("SELECT * FROM schools_directory_schools")).rowCount, 0);
      assert.equal((await client.query("SELECT count(*)::int n FROM schools_directory_schools")).rows[0].n > 0, true);
      assert.equal((await client.query("SELECT relforcerowsecurity FROM pg_class WHERE oid='schools_directory_schools'::regclass")).rows[0].relforcerowsecurity, true);
      assert.equal((await client.query("SELECT count(*)::int n FROM pg_policies WHERE tablename LIKE 'schools_directory_%' AND policyname='schools_directory_maintenance'")).rows[0].n, 4);
    });
    await t.test("current pins remain immutable and prevent destructive structure rollback", async () => {
      await tx(async store => store.setSchoolField(pinnedSchool, "school_name_zh", "合成改名", Number(pinnedBefore.directory_version)));
      assert.deepEqual((await client.query("SELECT * FROM schools_directory_references WHERE id=$1", [pinned.id])).rows[0], pinnedBefore);
      assert.deepEqual((await client.query("SELECT * FROM cases_school_targets ORDER BY id")).rows, targetsBefore);
      await assert.rejects(client.query("UPDATE schools_directory_references SET fields_json='{}' WHERE id=$1", [pinned.id]));
      await client.query("BEGIN");
      await assert.rejects(client.query(down), (error: unknown) => (error as {code?: string}).code === "2BP01");
      await client.query("ROLLBACK");
      assert.equal(await legacy(), legacyBefore);
      assert.deepEqual((await client.query("SELECT * FROM cases_school_targets ORDER BY id")).rows, targetsBefore);
    });
    await t.test("v72 retires only nine old tables, rejects unexpected dependencies and preserves current pins", async () => {
      await client.query("CREATE DATABASE directory_v72 OWNER tianxing_app");
      const retirement = new Client({ host: "127.0.0.1", port, database: "directory_v72", user: "tianxing_app" });
      try {
        await retirement.connect();
        const index = baseline.files.findIndex(file => file.name.includes("080_retire_legacy_school_tables"));
        assert.ok(index > 0);
        assert.ok(baseline.files.slice(index + 1).every(file => file.name.includes("hardening")));
        await retirement.query("BEGIN");
        for (const file of baseline.files.slice(0, index)) await retirement.query(file.contents);
        await retirement.query("COMMIT");
        const retired = ["schools_schools", "schools_snapshots", "schools_snapshot_records",
          "schools_overlay_revisions", "schools_overlay_fields", "schools_overlay_review_queue",
          "schools_resolved_revisions", "schools_provisional_records", "schools_change_review_receipts"];
        const countOld = async () => (await retirement.query(
          "SELECT count(*)::int n FROM pg_class WHERE relnamespace='public'::regnamespace AND relname=ANY($1)", [retired])).rows[0].n;
        const protectedDefinitions = async () => ({
          functions: (await retirement.query(`SELECT p.proname,pg_get_functiondef(p.oid) definition FROM pg_proc p
            JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND
            (p.proname LIKE 'schools_directory_%' OR p.proname='schools_validate_resolution_pin'
             OR p.proname LIKE 'cases_create_candidate_%' OR p.proname='cases_capture_directory_references') ORDER BY p.proname`)).rows,
          triggers: (await retirement.query(`SELECT tgname,pg_get_triggerdef(oid) definition FROM pg_trigger
            WHERE NOT tgisinternal AND (tgrelid IN (SELECT oid FROM pg_class WHERE relname LIKE 'schools_directory_%')
            OR tgname='cases_targets_resolution_pin_trg') ORDER BY tgname`)).rows,
          policies: (await retirement.query("SELECT * FROM pg_policies WHERE tablename LIKE 'schools_directory_%' ORDER BY tablename,policyname")).rows,
        });
        assert.equal(await countOld(), 9);
        const protectedBefore = await protectedDefinitions();
        const removal = baseline.files[index]!.contents;
        assert.doesNotMatch(removal.replace(/--[^\n]*/g, ""), /\bCASCADE\b/i);
        await retirement.query("CREATE VIEW synthetic_unexpected_dependency AS SELECT id FROM schools_schools");
        await retirement.query("BEGIN");
        await assert.rejects(retirement.query(removal), (error: unknown) => (error as {code?: string}).code === "2BP01");
        await retirement.query("ROLLBACK");
        assert.equal(await countOld(), 9);
        await retirement.query("DROP VIEW synthetic_unexpected_dependency");
        await retirement.query("BEGIN");
        await retirement.query(removal);
        assert.equal(await countOld(), 0);
        await retirement.query("ROLLBACK");
        assert.equal(await countOld(), 9);
        await retirement.query("BEGIN");
        await retirement.query(removal);
        await retirement.query("COMMIT");
        assert.equal(await countOld(), 0);
        assert.deepEqual(await protectedDefinitions(), protectedBefore);
        assert.equal((await retirement.query("SELECT count(*)::int n FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND relname LIKE 'schools_directory_%'")).rows[0].n, 5);
      } finally { await retirement.end(); }
    });
    await t.test("076 reverses at its historical boundary, preserving archives and REFERENCES privileges", async () => {
      // A second disposable database executes the actual prefix before 076.
      // Do not pretend 076 can be removed beneath the live 078 foreign keys.
      await client.query("CREATE DATABASE directory_076 OWNER tianxing_app");
      const historical = new Client({ host: "127.0.0.1", port, database: "directory_076", user: "tianxing_app" });
      const inspector = new Client({ host: "127.0.0.1", port, database: "directory_076", user: "postgres" });
      try {
        await historical.connect(); await inspector.connect();
        const index = baseline.files.findIndex(file => file.name.includes("076_expand_school_directory_structure"));
        assert.ok(index > 0);
        await historical.query("BEGIN");
        for (const file of baseline.files.slice(0, index)) await historical.query(file.contents);
        await historical.query("COMMIT");
        const oldSchool = randomUUID();
        await inspector.query("INSERT INTO identity_users(id,normalized_email,status,activated_at) VALUES($1,'archive@example.invalid','active',transaction_timestamp())", [actor]);
        await inspector.query("INSERT INTO access_organizations(id,display_name,status,created_by_user_id) VALUES($1,'Synthetic Archive','active',$2)", [org, actor]);
        await inspector.query("INSERT INTO schools_schools(id,organization_id,source_school_key) VALUES($1,$2,'synthetic-archive')", [oldSchool, org]);
        const archive = async () => (await inspector.query("SELECT * FROM schools_schools ORDER BY id")).rows;
        const archiveBefore = await archive();
        assert.equal(archiveBefore.length, 1);
        const privileges = async () => (await historical.query(`SELECT
          has_table_privilege(current_user,'access_organizations','REFERENCES') organization,
          has_table_privilege(current_user,'identity_users','REFERENCES') identity`)).rows[0];
        const before = await privileges();
        assert.deepEqual(before, { organization: false, identity: false });
        for (let attempt = 0; attempt < 2; attempt++) {
          await historical.query("BEGIN");
          await historical.query(up);
          assert.deepEqual(await privileges(), before);
          await historical.query("COMMIT");
          assert.deepEqual(await privileges(), before);
          assert.equal((await inspector.query("SELECT count(*)::int n FROM schools_directory_schools")).rows[0].n, 0);
          assert.deepEqual(await archive(), archiveBefore);
          await historical.query("BEGIN");
          await historical.query(down);
          await historical.query("COMMIT");
          assert.equal((await inspector.query("SELECT to_regclass('schools_directory_schools') t")).rows[0].t, null);
          assert.deepEqual(await archive(), archiveBefore);
        }
      } finally { await historical.end(); await inspector.end(); }
    });
  } finally {
    await application?.end(); await admin?.end();
    docker(["rm", "--force", name]);
  }
});

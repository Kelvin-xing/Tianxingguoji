import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

import { Client } from "pg";

import {
  composeK12Manifest,
  parseK12Module,
  type K12Module,
} from "../../modules/cases/public.ts";
import {
  LOCAL_SYNTHETIC_ORGANIZATION,
  getLocalSyntheticPrincipal,
} from "../../modules/identity/server.ts";
import { loadLocalSyntheticConfig } from "../../lib/runtime/local-synthetic-config.ts";
import {
  ONE_ROLE_BASELINE_ID,
  ONE_ROLE_CANONICAL_ROLE,
  ONE_ROLE_MARKER_SCHEMA,
  ONE_ROLE_MARKER_TABLE,
  ONE_ROLE_SOURCE_COUNT,
  ONE_ROLE_TRANSFORM_VERSION,
  verifyCommittedOneRoleBaseline,
} from "./generate-one-role-baseline.ts";
import { readOneRoleBaselineTarget } from "./run-one-role-baseline.ts";

const MANIFEST_ID = "30000000-0000-4000-8000-000000000002";
const MANIFEST_COMPOSITION_VERSION = "local-release1-v2";
const MODULE_FILES = Object.freeze([
  "schema/k12/student-profile.v1.json",
  "schema/k12/education-profile.v1.json",
  "schema/k12/school-preferences.v1.json",
  "schema/k12/family-context.v1.json",
]);
const STUDENTS = Object.freeze([
  Object.freeze({
    id: "20000000-0000-4000-8000-000000000101",
    displayName: "Local Student A",
    dateOfBirth: "2014-03-12",
    contactEmail: "student-a@local.invalid",
    contactPhone: "+852 5555 0101",
    guardianId: "20000000-0000-4000-8000-000000000201",
    guardianName: "Local Guardian A",
    guardianEmail: "guardian-a@local.invalid",
    guardianPhone: "+852 5555 0201",
    relationshipId: "20000000-0000-4000-8000-000000000301",
    relationshipType: "parent",
  }),
  Object.freeze({
    id: "20000000-0000-4000-8000-000000000102",
    displayName: "Local Student B",
    dateOfBirth: "2012-09-21",
    contactEmail: null,
    contactPhone: null,
    guardianId: "20000000-0000-4000-8000-000000000202",
    guardianName: "Local Guardian B",
    guardianEmail: "guardian-b@local.invalid",
    guardianPhone: "+852 5555 0202",
    relationshipId: "20000000-0000-4000-8000-000000000302",
    relationshipType: "parent",
  }),
]);

type RuntimeEnvironment = Readonly<Record<string, string | undefined>>;

export interface LocalRelease1SeedTarget {
  readonly ownerConnectionString: string;
  readonly runtimeConnectionString: string;
}

export class LocalRelease1SeedSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalRelease1SeedSafetyError";
  }
}

export function readLocalRelease1SeedTarget(
  environment: RuntimeEnvironment = process.env,
): LocalRelease1SeedTarget {
  try {
    const baseline = readOneRoleBaselineTarget(environment);
    const runtime = loadLocalSyntheticConfig(environment).database.connectionString;
    if (baseline.ssl !== false || new URL(runtime).toString() !== baseline.connectionString) {
      throw new LocalRelease1SeedSafetyError("Local Release 1 seed target is inconsistent.");
    }
    return Object.freeze({
      ownerConnectionString: baseline.connectionString,
      runtimeConnectionString: runtime,
    });
  } catch {
    throw new LocalRelease1SeedSafetyError("Local Release 1 seed target is invalid.");
  }
}

export async function seedLocalRelease1(
  target: LocalRelease1SeedTarget,
): Promise<Readonly<{
  students: number;
  guardians: number;
  relationships: number;
  manifests: number;
  fields: number;
  schools: number;
  schoolSnapshots: number;
  schoolRecords: number;
}>> {
  const baseline = await verifyCommittedOneRoleBaseline();
  const modules = await loadSchemaModules();
  const owner = new Client({
    connectionString: target.ownerConnectionString,
    application_name: "tianxing-local-release1-seed",
    connectionTimeoutMillis: 3_000,
    query_timeout: 5_000,
    ssl: false,
  });
  await owner.connect();
  try {
    await assertOwnerConnection(owner, sha256(baseline.manifestJson));
    await owner.query("BEGIN");
    try {
      await owner.query("SELECT set_config('app.organization_id', $1, true)", [
        LOCAL_SYNTHETIC_ORGANIZATION.id,
      ]);
      await owner.query("SELECT set_config('app.actor_user_id', $1, true)", [
        getLocalSyntheticPrincipal("founder").userId,
      ]);
      await seedStudentsAndGuardians(owner);
      await seedManifest(owner, modules);
      const counts = await verifySeed(owner, modules);
      await owner.query("COMMIT");
      await verifyRuntimeBoundary(target.runtimeConnectionString);
      return counts;
    } catch (error) {
      await owner.query("ROLLBACK");
      throw error;
    }
  } finally {
    await owner.end();
  }
}

async function loadSchemaModules(): Promise<readonly K12Module[]> {
  const modules = await Promise.all(MODULE_FILES.map(async (path) => {
    const parsed = parseK12Module(JSON.parse(await readFile(path, "utf8")));
    if (parsed.catalogueStatus !== "approved" || parsed.productionEnabled !== true) {
      throw new LocalRelease1SeedSafetyError(`Schema module is not approved: ${path}`);
    }
    return parsed;
  }));
  const layers = modules.map(({ layer }) => layer).sort();
  if (layers.join(",") !== "admission_route,base,education_stage,school_system") {
    throw new LocalRelease1SeedSafetyError("Release 1 manifest requires exactly four schema layers.");
  }
  return Object.freeze(modules);
}

async function assertOwnerConnection(client: Client, manifestSha256: string): Promise<void> {
  const result = await client.query<{
    database_name: string;
    user_name: string;
    database_owner: string;
    rolcanlogin: boolean;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolinherit: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
  }>(
    `SELECT current_database() AS database_name, current_user AS user_name,
            pg_get_userbyid(database_row.datdba) AS database_owner,
            role_row.rolcanlogin, role_row.rolsuper, role_row.rolcreatedb,
            role_row.rolcreaterole, role_row.rolinherit, role_row.rolreplication,
            role_row.rolbypassrls
       FROM pg_database AS database_row
       JOIN pg_roles AS role_row ON role_row.rolname = current_user
      WHERE database_row.datname = current_database()`,
  );
  const row = result.rows[0];
  if (
    row?.database_name !== "tianxing" || row.user_name !== ONE_ROLE_CANONICAL_ROLE ||
    row.database_owner !== ONE_ROLE_CANONICAL_ROLE || !row.rolcanlogin || row.rolsuper ||
    row.rolcreatedb || row.rolcreaterole || row.rolinherit || row.rolreplication ||
    row.rolbypassrls
  ) {
    throw new LocalRelease1SeedSafetyError("Connected database identity is not the local owner.");
  }
  const marker = await client.query<{
    baseline_id: string;
    transform_version: string;
    manifest_sha256: string;
    source_migration_count: number;
  }>(`
    SELECT baseline_id, transform_version, manifest_sha256, source_migration_count
      FROM ${ONE_ROLE_MARKER_SCHEMA}.${ONE_ROLE_MARKER_TABLE}
     WHERE baseline_id = $1
  `, [ONE_ROLE_BASELINE_ID]);
  const installed = marker.rows[0];
  if (
    installed?.transform_version !== ONE_ROLE_TRANSFORM_VERSION ||
    installed.manifest_sha256 !== manifestSha256 ||
    installed.source_migration_count !== ONE_ROLE_SOURCE_COUNT
  ) {
    throw new LocalRelease1SeedSafetyError("Local one-role baseline marker is inconsistent.");
  }
}

async function seedStudentsAndGuardians(client: Client): Promise<void> {
  for (const student of STUDENTS) {
    await client.query(
      `INSERT INTO crm_students
        (id, organization_id, display_name, date_of_birth, contact_email, contact_phone, status)
       VALUES ($1,$2,$3,$4,$5,$6,'active') ON CONFLICT (id) DO NOTHING`,
      [student.id, LOCAL_SYNTHETIC_ORGANIZATION.id, student.displayName,
        student.dateOfBirth, student.contactEmail, student.contactPhone],
    );
    await client.query(
      `INSERT INTO crm_guardians
        (id, organization_id, display_name, email, phone, status)
       VALUES ($1,$2,$3,$4,$5,'active') ON CONFLICT (id) DO NOTHING`,
      [student.guardianId, LOCAL_SYNTHETIC_ORGANIZATION.id, student.guardianName,
        student.guardianEmail, student.guardianPhone],
    );
    await client.query(
      `INSERT INTO crm_student_guardian_relationships
        (id, organization_id, student_id, guardian_id, relationship_type,
         is_legal_guardian, is_primary_contact, is_emergency_contact,
         is_billing_contact, notification_consent, starts_at)
       VALUES ($1,$2,$3,$4,$5,true,true,true,true,true,transaction_timestamp())
       ON CONFLICT (id) DO NOTHING`,
      [student.relationshipId, LOCAL_SYNTHETIC_ORGANIZATION.id, student.id,
        student.guardianId, student.relationshipType],
    );
  }
}

async function seedManifest(client: Client, modules: readonly K12Module[]): Promise<void> {
  const byLayer = new Map(modules.map((module) => [module.layer, module]));
  const hash = composeK12Manifest(modules).contentSha256;
  const founder = getLocalSyntheticPrincipal("founder");
  const existing = await client.query<{ status: string }>(
    "SELECT status FROM cases_schema_manifests WHERE id = $1",
    [MANIFEST_ID],
  );
  if (existing.rows[0]) {
    if (existing.rows[0].status !== "approved") {
      throw new LocalRelease1SeedSafetyError("Existing local manifest is not approved.");
    }
    return;
  }
  await client.query(
    `INSERT INTO cases_schema_manifests
      (id, application_type, composition_version, base_module_id, base_module_version,
       education_stage_module_id, education_stage_module_version, school_system_module_id,
       school_system_module_version, admission_route_module_id, admission_route_module_version,
       content_sha256, status)
     VALUES ($1,'k12',$11,$2,$3,$4,$5,$6,$7,$8,$9,$10,'candidate')`,
    [MANIFEST_ID, byLayer.get("base")!.moduleId, byLayer.get("base")!.version,
      byLayer.get("education_stage")!.moduleId, byLayer.get("education_stage")!.version,
      byLayer.get("school_system")!.moduleId, byLayer.get("school_system")!.version,
      byLayer.get("admission_route")!.moduleId, byLayer.get("admission_route")!.version,
      hash, MANIFEST_COMPOSITION_VERSION],
  );
  for (const schemaModule of modules) {
    for (const field of schemaModule.fields) {
      await client.query(
        `INSERT INTO cases_schema_manifest_fields
          (manifest_id, module_layer, module_id, module_version, field_id,
           value_type, visibility, blocking_stages)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
         ON CONFLICT (manifest_id, module_layer, module_id, module_version, field_id) DO NOTHING`,
        [MANIFEST_ID, schemaModule.layer, schemaModule.moduleId, schemaModule.version, field.fieldId,
          field.valueType, field.visibility,
          JSON.stringify(field.blockingStages.map(toStoredBlockerStage))],
      );
    }
  }
  await client.query(
    `UPDATE cases_schema_manifests
        SET status = 'approved', approved_by_user_id = $2,
            approved_at = transaction_timestamp(), updated_at = transaction_timestamp()
      WHERE id = $1 AND status = 'candidate'`,
    [MANIFEST_ID, founder.userId],
  );
}

async function verifySeed(client: Client, modules: readonly K12Module[]) {
  const expectedFields = modules.reduce((total, module) => total + module.fields.length, 0);
  const result = await client.query<{
    students: number;
    guardians: number;
    relationships: number;
    manifests: number;
    fields: number;
    schools: number;
    school_snapshots: number;
    school_records: number;
  }>(
    `SELECT
       (SELECT count(*)::int FROM crm_students WHERE id = ANY($1::uuid[])) AS students,
       (SELECT count(*)::int FROM crm_guardians WHERE id = ANY($2::uuid[])) AS guardians,
       (SELECT count(*)::int FROM crm_student_guardian_relationships WHERE id = ANY($3::uuid[])) AS relationships,
       (SELECT count(*)::int FROM cases_schema_manifests WHERE id = $4 AND status = 'approved') AS manifests,
       (SELECT count(*)::int FROM cases_schema_manifest_fields WHERE manifest_id = $4) AS fields,
       0::int AS schools, 0::int AS school_snapshots, 0::int AS school_records`,
    [STUDENTS.map(({ id }) => id), STUDENTS.map(({ guardianId }) => guardianId),
      STUDENTS.map(({ relationshipId }) => relationshipId), MANIFEST_ID],
  );
  const counts = result.rows[0];
  if (!counts || counts.students !== STUDENTS.length || counts.guardians !== STUDENTS.length ||
      counts.relationships !== STUDENTS.length || counts.manifests !== 1 ||
      counts.fields !== expectedFields || counts.schools !== 0 ||
      counts.school_snapshots !== 0 || counts.school_records !== 0) {
    throw new LocalRelease1SeedSafetyError("Local Release 1 seed is inconsistent.");
  }
  return Object.freeze({
    students: counts.students,
    guardians: counts.guardians,
    relationships: counts.relationships,
    manifests: counts.manifests,
    fields: counts.fields,
    schools: counts.schools,
    schoolSnapshots: counts.school_snapshots,
    schoolRecords: counts.school_records,
  });
}

async function verifyRuntimeBoundary(connectionString: string): Promise<void> {
  const runtime = new Client({
    connectionString,
    application_name: "tianxing-local-release1-verifier",
    connectionTimeoutMillis: 3_000,
    query_timeout: 5_000,
    ssl: false,
  });
  await runtime.connect();
  try {
    await runtime.query("BEGIN");
    await runtime.query("SELECT set_config('app.organization_id', $1, true)", [
      LOCAL_SYNTHETIC_ORGANIZATION.id,
    ]);
    await runtime.query("SELECT set_config('app.actor_user_id', $1, true)", [
      getLocalSyntheticPrincipal("founder").userId,
    ]);
    const visible = await runtime.query<{ students: number; manifests: number; schools: number }>(
      `SELECT
         (SELECT count(*)::int
            FROM crm_students
           WHERE id = ANY($1::uuid[])
             AND status = 'active') AS students,
         (SELECT count(*)::int FROM cases_list_approved_manifests() WHERE id = $2) AS manifests,
         0::int AS schools`,
      [STUDENTS.map(({ id }) => id), MANIFEST_ID],
    );
    await runtime.query("ROLLBACK");
    if (visible.rows[0]?.students !== STUDENTS.length || visible.rows[0]?.manifests !== 1 ||
        visible.rows[0]?.schools !== 0) {
      throw new LocalRelease1SeedSafetyError("Local application runtime boundary is inconsistent.");
    }
  } finally {
    await runtime.end();
  }
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function toStoredBlockerStage(stage: string): string {
  if (stage === "background_collection") return "background_complete";
  if (stage === "school_selection_confirmed") return "selection_ready";
  throw new LocalRelease1SeedSafetyError(`Unsupported K12 blocker stage: ${stage}`);
}

async function runCli(environment: RuntimeEnvironment): Promise<void> {
  const result = await seedLocalRelease1(readLocalRelease1SeedTarget(environment));
  process.stdout.write(`${JSON.stringify({ ...result, status: "pass" }, null, 2)}\n`);
}

const isMainModule =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  runCli(process.env).catch((error: unknown) => {
    const unsafeMessage = error instanceof Error ? error.message : "Unknown local Release 1 seed failure.";
    const secrets = [
      process.env.ONE_ROLE_BASELINE_DATABASE_URL ?? "",
      process.env.LOCAL_SYNTHETIC_DATABASE_URL ?? "",
    ].filter(Boolean);
    process.stderr.write(`${secrets.reduce((message, secret) => message.replaceAll(secret, "[redacted]"), unsafeMessage)}\n`);
    process.exitCode = 1;
  });
}

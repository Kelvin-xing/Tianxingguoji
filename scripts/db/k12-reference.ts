import { readFile } from "node:fs/promises";
import type { Client } from "pg";
import { composeK12Manifest, parseK12Module, type K12Module } from "../../modules/cases/public.ts";

export const MANIFEST_ID = "30000000-0000-4000-8000-000000000002";
const MANIFEST_COMPOSITION_VERSION = "local-release1-v2";
const MODULE_FILES = Object.freeze([
  "schema/k12/student-profile.v1.json",
  "schema/k12/education-profile.v1.json",
  "schema/k12/school-preferences.v1.json",
  "schema/k12/family-context.v1.json",
]);
export async function loadSchemaModules(): Promise<readonly K12Module[]> {
  const modules = await Promise.all(MODULE_FILES.map(async (path) => {
    const parsed = parseK12Module(JSON.parse(await readFile(path, "utf8")));
    if (parsed.catalogueStatus !== "approved" || parsed.productionEnabled !== true) {
      throw new Error(`Schema module is not approved: ${path}`);
    }
    return parsed;
  }));
  const layers = modules.map(({ layer }) => layer).sort();
  if (layers.join(",") !== "admission_route,base,education_stage,school_system") {
    throw new Error("Release 1 manifest requires exactly four schema layers.");
  }
  return Object.freeze(modules);
}

export async function seedManifest(client: Client, modules: readonly K12Module[], approverId: string): Promise<void> {
  const byLayer = new Map(modules.map((module) => [module.layer, module]));
  const hash = composeK12Manifest(modules).contentSha256;
  const existing = await client.query<{ status: string; content_sha256: string }>(
    "SELECT status, content_sha256 FROM cases_schema_manifests WHERE id = $1",
    [MANIFEST_ID],
  );
  if (existing.rows[0]) {
    if (existing.rows[0].status !== "approved" || existing.rows[0].content_sha256 !== hash) {
      throw new Error("Existing local manifest is not approved.");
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
    [MANIFEST_ID, approverId],
  );
}

function toStoredBlockerStage(stage: string): string {
  if (stage === "background_collection") return "background_complete";
  if (stage === "school_selection_confirmed") return "selection_ready";
  throw new Error(`Unsupported K12 blocker stage: ${stage}`);
}


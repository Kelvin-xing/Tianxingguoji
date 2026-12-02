import "server-only";
import { SchoolResolutionError, type ResolvedSchoolTargetView } from "../application/resolved-view.ts";
import type { JsonValue } from "../domain/contract.ts";

export interface SchoolResolutionTransaction {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string, values?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount: number }>;
}

/** Compatibility port for existing fixed-reference consumers; reads only the new directory. */
export class PostgresqlResolvedSchoolTransaction {
  async listCurrentResolvedSchools(input: {
    readonly transaction: SchoolResolutionTransaction;
    readonly organizationId: string;
  }): Promise<readonly ResolvedSchoolTargetView[]> {
    const result = await input.transaction.query(
      "SELECT * FROM schools_directory_reference_options() WHERE organization_id=$1",
      [input.organizationId],
    );
    return result.rows.map(directoryView);
  }

  async readCurrentResolvedSchool(input: {
    readonly transaction: SchoolResolutionTransaction;
    readonly organizationId: string;
    readonly schoolId: string;
  }): Promise<ResolvedSchoolTargetView> {
    const result = await input.transaction.query(
      "SELECT * FROM schools_directory_reference_options() WHERE organization_id=$1 AND school_id=$2",
      [input.organizationId, input.schoolId],
    );
    if (result.rows.length !== 1) throw new SchoolResolutionError("SCHOOL_RESOLUTION_NOT_FOUND");
    return directoryView(result.rows[0]!);
  }

  async appendResolvedRevision(input: {
    readonly transaction: SchoolResolutionTransaction;
    readonly organizationId: string;
    readonly proposedResolvedRevisionId: string;
    readonly resolved: ResolvedSchoolTargetView;
    readonly createdAtMs: number;
  }): Promise<ResolvedSchoolTargetView> {
    if (input.resolved.view.organizationId !== input.organizationId) {
      throw new SchoolResolutionError("SCHOOL_RESOLUTION_INVALID");
    }
    await input.transaction.query("SELECT cases_capture_directory_references($1::jsonb)", [JSON.stringify([{
      school_id: input.resolved.view.schoolId,
      pinned_resolved_revision_id: input.resolved.pin.resolvedRevisionId,
      pinned_resolution_sha256: input.resolved.pin.resolutionSha256,
    }])]);
    return input.resolved;
  }
}

function directoryView(row: Record<string, unknown>): ResolvedSchoolTargetView {
  if (typeof row.id !== "string" || typeof row.school_id !== "string" ||
      typeof row.organization_id !== "string" || typeof row.resolution_sha256 !== "string" ||
      !row.fields_json || typeof row.fields_json !== "object" || Array.isArray(row.fields_json)) {
    throw new SchoolResolutionError("SCHOOL_RESOLUTION_INVALID");
  }
  return {
    view: { organizationId: row.organization_id, schoolId: row.school_id,
      sourceSchoolKey: row.school_id, baseSnapshotId: row.id, overlayRevisionId: null, overlayRevisionNumber: null,
      fields: row.fields_json as Record<string, JsonValue>, provenance: {}, conflicts: [],
      resolutionSha256: row.resolution_sha256 },
    pin: { resolvedRevisionId: row.id, baseSnapshotId: row.id, overlayRevisionId: null,
      resolutionSha256: row.resolution_sha256, provenance: {} },
  };
}

export function resolvedSchoolDisplayName(
  fields: Readonly<Record<string, JsonValue>>,
  sourceSchoolKey: string,
): string {
  for (const name of [fields.school_name_zh, fields.school_name_en]) {
    if (typeof name === "string" && name.trim().length > 0) return name.trim();
  }
  if (sourceSchoolKey.trim().length > 0) return sourceSchoolKey.trim();
  throw new SchoolResolutionError("SCHOOL_RESOLUTION_INVALID");
}

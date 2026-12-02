import assert from "node:assert/strict";
import test from "node:test";

import {
  PostgresqlResolvedSchoolTransaction,
  resolvedSchoolDisplayName,
  type SchoolResolutionTransaction,
} from "../../modules/schools/infrastructure/postgresql-resolved-view-transaction.ts";

const ORGANIZATION_ID = "20000000-0000-4000-8000-000000000001";
const SCHOOL_ID = "20000000-0000-4000-8000-000000000002";
const REVISION_ID = "20000000-0000-4000-8000-000000000004";

test("reads only the new directory with its immutable option token", async () => {
  const transaction = new ScriptedTransaction([
    rows([baseRow()]),
    empty(),
  ]);
  const collaborator = new PostgresqlResolvedSchoolTransaction();

  const result = await collaborator.listCurrentResolvedSchools({ transaction, organizationId: ORGANIZATION_ID });

  assert.equal(result.length, 1);
  assert.equal(result[0]?.view.schoolId, SCHOOL_ID);
  assert.equal(result[0]?.pin.resolvedRevisionId, REVISION_ID);
  assert.equal(resolvedSchoolDisplayName(result[0]!.view.fields, "fallback"), "合成学校");
  assert.match(result[0]!.view.resolutionSha256, /^[0-9a-f]{64}$/);
});

test("captures the exact new-directory token through the protected capture function", async () => {
  const readTransaction = new ScriptedTransaction([
    rows([baseRow()]),
    empty(),
  ]);
  const collaborator = new PostgresqlResolvedSchoolTransaction();
  const resolved = await collaborator.readCurrentResolvedSchool({
    transaction: readTransaction,
    organizationId: ORGANIZATION_ID,
    schoolId: SCHOOL_ID,
  });
  assert.match(readTransaction.statements[0] ?? "", /schools_directory_reference_options/);

  const appendTransaction = new ScriptedTransaction([
    empty(),
    rows([{ id: REVISION_ID }]),
  ]);
  const persisted = await collaborator.appendResolvedRevision({
    transaction: appendTransaction,
    organizationId: ORGANIZATION_ID,
    proposedResolvedRevisionId: "20000000-0000-4000-8000-000000000005",
    resolved,
    createdAtMs: Date.parse("2026-08-18T00:00:00.000Z"),
  });

  assert.equal(persisted.pin.resolvedRevisionId, REVISION_ID);
  assert.match(appendTransaction.statements[0] ?? "", /cases_capture_directory_references/);
  assert.doesNotMatch(appendTransaction.statements.join("\n"), /schools_resolved_revisions|schools_snapshots/);
});

class ScriptedTransaction implements SchoolResolutionTransaction {
  readonly statements: string[] = [];
  private readonly results: Array<{ readonly rows: readonly Record<string, unknown>[]; readonly rowCount: number }>;

  constructor(results: Array<{ readonly rows: readonly Record<string, unknown>[]; readonly rowCount: number }>) {
    this.results = [...results];
  }

  async query<Row extends Record<string, unknown>>(text: string) {
    this.statements.push(text);
    const result = this.results.shift();
    if (!result) throw new Error("Unexpected school transaction query.");
    return result as { readonly rows: readonly Row[]; readonly rowCount: number };
  }
}

function baseRow() {
  return {
    school_id: SCHOOL_ID,
    id: REVISION_ID, organization_id: ORGANIZATION_ID, resolution_sha256: "a".repeat(64),
    source_school_key: "synthetic-school-001",
    fields_json: {
      school_key: "synthetic-school-001",
      school_name_zh: "合成学校",
      school_name_en: "Synthetic School",
      district: "Central",
    },
  };
}

function rows(values: readonly Record<string, unknown>[]) {
  return { rows: values, rowCount: values.length };
}

function empty() {
  return { rows: [], rowCount: 0 };
}

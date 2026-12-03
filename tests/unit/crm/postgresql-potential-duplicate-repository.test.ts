import assert from "node:assert/strict";
import test from "node:test";
import { PostgresqlPotentialDuplicateRepository, findPotentialDuplicateCandidatesInTransaction } from "../../../modules/crm/infrastructure/postgresql-potential-duplicate-repository.ts";
import type { TenantTransaction, TenantTransactionRunner } from "../../../modules/shared/server.ts";
const input={organizationId:"61000000-0000-4000-8000-000000000001",actorUserId:"61000000-0000-4000-8000-000000000002",kind:"student" as const,name:"A",email:null,phone:null};

type CandidateRow = { id: string; display_name: string; email: null; phone: null; record_version: number };

function fixture(rows: CandidateRow[]) {
  let candidateSql = "";
  const tx: TenantTransaction = {
    async query<Row>({ text }: Parameters<TenantTransaction["query"]>[0]) {
      if (text.includes("FROM access_trial_members")) return { rows: [] };
      candidateSql = text;
      return { rows: rows as unknown as Row[] };
    },
  };
  const runner: TenantTransactionRunner = { run: (_context, operation) => operation(tx) };
  return { tx, runner, get sql() { return candidateSql; } };
}

const first = { id: "a", display_name: "A", email: null, phone: null, record_version: 2 };

test("class query is unlocked and unbounded", async () => {
  const db = fixture([first]);
  const result = await new PostgresqlPotentialDuplicateRepository(db.runner).findCandidates(input);
  assert.equal(result.candidateVersion, "a:2");
  assert.doesNotMatch(db.sql, /FOR SHARE|LIMIT/);
});

test("helper locks rows and preserves complete candidate version", async () => {
  const db = fixture([first, { ...first, id: "b", display_name: "B", record_version: 3 }]);
  const result = await findPotentialDuplicateCandidatesInTransaction(db.tx, input, true);
  assert.match(db.sql, /ORDER BY id FOR SHARE/);
  assert.doesNotMatch(db.sql, /LIMIT/);
  assert.equal(result.candidateVersion, "a:2,b:3");
  assert.equal(result.candidates[1]?.displayName, "B");
});

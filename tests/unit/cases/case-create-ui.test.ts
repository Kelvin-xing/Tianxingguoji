import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { withZhCopy } from "../helpers/zh-source.ts";

const root = new URL("../../../", import.meta.url);

test("case directory keeps intake entry separate from case management", async () => {
  const [form, directory] = await Promise.all([
    source("components/crm/CaseIntakeWorkspace.tsx"),
    source("app/(erp)/cases/page.tsx"),
  ]);
  assert.match(form, /listIntakeOptions\(\{ business_category: businessCategory \}\)/);
  assert.match(form, /createK12Case\(/);
  assert.match(directory, /<Link href="\/cases\/new"/);
  assert.doesNotMatch(directory, /<Metric /);
});

test("case pages use the module client without direct fetch or response assertions", async () => {
  const files = await Promise.all([
    source("components/crm/CaseIntakeWorkspace.tsx"),
    source("app/(erp)/cases/new/page.tsx"),
    source("app/(erp)/cases/page.tsx"),
  ]);
  assert.equal(files.every((content) => !/\bfetch\(|response\.json\(/.test(content)), true);
  assert.match(files[0]!, /listIntakeOptions\(\{ business_category: businessCategory \}\)/);
  assert.match(files[0]!, /createK12Case\(/);
  assert.match(files[1]!, /<CaseIntakeWorkspace/);
  assert.match(files[2]!, /listCases\(\)/);
});

test("case directory uses a searchable status and stage filter instead of summary cards", async () => {
  const directory = await source("app/(erp)/cases/page.tsx");
  assert.match(directory, /type CaseStatusFilter = 'all' \| 'active' \| 'closed'/);
  assert.match(directory, /<Select label="案件狀態"/);
  assert.match(directory, /<Select label="案件階段"/);
  assert.match(directory, /i18n\.t\('caseUi\.list\.count', \{ count: caseRecords\.length \}\)/);
  assert.match(JSON.parse(await readFile(new URL("../../../i18n/zh-TW.json", import.meta.url), "utf8")).caseUi.list.count, /^共 \{\{count\}\} 宗案件/);
  assert.doesNotMatch(directory, /<Metric /);
  assert.match(directory, /\{caseStageLabels\(\)\[item\.stage\]\}/);
  assert.match(directory, /application_in_progress: '申請處理中'/);
  assert.doesNotMatch(directory, /primaryRole|>Advisor</);
  assert.match(directory, /<strong>\{item.studentName/);
  assert.match(directory, /\{formatDate\(item\.updatedAt\)\}/);
});

test("case UI does not display identifiers or leak implementation and request details", async () => {
  const directory = await source("app/(erp)/cases/page.tsx");
  assert.doesNotMatch(directory, /PostgreSQL|Neon|synthetic|UUID|database constraint|organization-scoped|localStorage|sessionStorage|console\./i);
  assert.doesNotMatch(directory, /JSON\.stringify\(|idempotency-key/i);
  assert.doesNotMatch(directory, /\{item\.studentId\}<\/div>/);
});

async function source(path: string): Promise<string> {
  return withZhCopy(await readFile(new URL(path, root), "utf8"));
}

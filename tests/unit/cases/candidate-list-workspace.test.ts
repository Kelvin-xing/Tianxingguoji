import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../../", import.meta.url);

test("Case detail embeds CandidateList workspace with authoritative Case facts", async () => {
  const page = await source("app/(erp)/cases/[caseId]/page.tsx");
  assert.match(page, /<CandidateListWorkspace/);
  assert.match(page, /initialCaseRecordVersion=\{record\.recordVersion\}/);
  assert.match(page, /initialCaseStage=\{record\.stage\}/);
  assert.match(page, /initialWorkflowStatus=\{record\.workflowStatus\}/);
  assert.match(page, /selectionReady=\{assessment\.status === 'background_complete'/);
  assert.doesNotMatch(page, /mockCandidate|previewCandidate/);
});

test("CandidateList workspace reads all frozen inputs and reloads after every command", async () => {
  const workspace = await source("components/cases/CandidateListWorkspace.tsx");
  for (const operation of [
    "listCandidateLists",
    "listCandidateSchoolOptions",
    "getGuardianConfirmationOptions",
    "createCandidateList",
    "reviewCandidateList",
    "recordGuardianCandidateListDecision",
  ]) {
    assert.match(workspace, new RegExp(`\\b${operation}\\b`));
  }
  assert.match(workspace, /const authoritative = await listCandidateLists\(caseId\)/);
  assert.match(workspace, /saved\.record_version !== receipt\.record_version/);
  assert.match(workspace, /router\.refresh\(\)/);
  assert.match(workspace, /CandidateListIdempotencyAttempt/);
  assert.doesNotMatch(workspace, /\bfetch\(|localStorage|sessionStorage/);
});

test("CandidateList workspace exposes bounded states, fields and accessible controls", async () => {
  const workspace = await source("components/cases/CandidateListWorkspace.tsx");
  const zh = await candidateCopy("zh-TW");
  for (const [key, copy] of [
    ["loadingTitle", "正在載入候選學校名單"],
    ["readOnlyTitle", "候選學校名單為唯讀"],
    ["unavailableTitle", "候選學校名單暫時不可用"],
    ["emptyTitle", "尚未建立候選名單"],
    ["createVersion", "建立新版本"],
    ["reviewTitle", "名單審核"],
    ["guardianTitle", "家長確認"],
  ]) {
    assert.ok(workspace.includes(`"candidateUi.${key}"`), `missing ${key}`);
    assert.equal(zh[key], copy);
  }
  assert.match(workspace, /maxLength=\{1000\}/);
  assert.match(workspace, /selectedSchoolIds\.length >= 50/);
  assert.match(workspace, /type="datetime-local"/);
  assert.match(workspace, /onInput=\{\(event\) => setApplicationDeadline\(school\.school_id, event\.currentTarget\.value\)\}/);
  assert.match(workspace, /onInput=\{\(event\) => setDecidedAt\(event\.currentTarget\.value\)\}/);
  assert.match(workspace, /application_deadline: new Date\(applicationDeadlines\[school\.school_id\]!\)\.toISOString\(\)/);
  assert.equal(zh.overdueRisk, "已逾期風險");
  assert.equal(zh.deadlineMissing, "未記錄（歷史版本）");
  assert.equal(zh.guardianSavedPending, "確認已儲存，申請任務待自動恢復。");
  assert.match(workspace, /copy\("candidateUi\.guardianSaved", \{ count: receipt\.automation\.provisioned_count \}\)/);
  assert.equal(zh.guardianSaved, "確認已儲存，已自動建立 {{count}} 項申請任務。");
  assert.match(workspace, /guardianConfirmationTimeError\(decidedAt, approvedAt\)/);
  assert.match(workspace, /step="0.001"/);
  assert.match(workspace, /role="group" aria-label=\{t\("candidateUi\.schoolsGroup"\)\}/);
  assert.equal(zh.schoolsGroup, "候選學校");
  assert.match(workspace, /grid grid-cols-1 md:grid-cols-2/);
  assert.doesNotMatch(workspace, /Guardian.*登入|guardian.*login/i);
});

test("CandidateList client enforces exact DTO keys and command route contracts", async () => {
  const client = await source("components/cases/candidate-list-client.ts");
  assert.match(client, /exactRecord\(value, \["items"\]\)/);
  assert.match(client, /guardian-confirmation-options/);
  assert.match(client, /schools\/options\?limit=100/);
  assert.match(client, /candidate-lists\/\$\{versionId\}\/review/);
  assert.match(client, /candidate-lists\/\$\{versionId\}\/guardian-decision/);
  assert.match(client, /expected_case_record_version/);
  assert.match(client, /expected_list_record_version/);
  assert.match(client, /bound_founder_decision_sha256/);
  assert.match(client, /application_deadline/);
  assert.match(client, /application_tasks/);
  assert.match(client, /requested_count/);
  assert.match(client, /provisioned_count/);
  assert.doesNotMatch(client, /email|phone_number|token|secret/i);
});

async function source(path: string): Promise<string> {
  return readFile(new URL(path, root), "utf8");
}

test("a stale school pin reloads school options and keeps the advisor draft for review", async () => {
  const workspace = await source("components/cases/CandidateListWorkspace.tsx");
  assert.match(workspace, /if \(!\(await refreshChangedSchools\(error, chosen\)\)\)\s*await handleCommandFailure\(error\);/);
  const refresh = workspace.slice(workspace.indexOf("async function refreshChangedSchools"), workspace.indexOf("async function reloadAfterCommand"));
  assert.match(refresh, /classifyCandidateListFailure\(error\) !== "conflict"/);
  assert.match(refresh, /latest = await listCandidateSchoolOptions\(\)/);
  assert.match(refresh, /now\.resolved_revision_id !== school\.resolved_revision_id \|\| now\.resolution_sha256 !== school\.resolution_sha256/);
  assert.match(refresh, /setSchools\(latest\)/);
  assert.match(refresh, /copy\("candidateUi\.schoolsChanged"\)/);
  assert.match((await candidateCopy("zh-TW")).schoolsChanged, /所選學校的資料剛更新/);
  // The draft (deadlines and summary) survives; only schools that no longer exist are deselected.
  assert.doesNotMatch(refresh, /setApplicationDeadlines|setChangeSummary/);
});

test("candidate list text lives in both language files", async () => {
  const workspace = await source("components/cases/CandidateListWorkspace.tsx");
  assert.doesNotMatch(workspace, /[一-鿿]/u);
  const [zh, en] = await Promise.all([candidateCopy("zh-TW"), candidateCopy("en")]);
  const keys = (value: unknown, prefix = ""): string[] => typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`)) : [prefix.slice(0, -1)];
  assert.deepEqual(keys(en).sort(), keys(zh).sort());
  for (const [, key] of workspace.matchAll(/\bt\(\s*"candidateUi\.([\w.]+)"/g)) assert.ok(keys(zh).includes(key!), `missing candidateUi.${key}`);
  for (const status of ["draft", "submitted", "awaiting_guardian", "confirmed", "returned"]) assert.equal(typeof zh.status[status], "string");
  for (const channel of ["phone", "wechat", "in_person"]) assert.equal(typeof en.channels[channel], "string");
});

async function candidateCopy(language: "zh-TW" | "en") {
  return JSON.parse(await readFile(new URL(`../../../i18n/${language}.json`, import.meta.url), "utf8")).candidateUi;
}

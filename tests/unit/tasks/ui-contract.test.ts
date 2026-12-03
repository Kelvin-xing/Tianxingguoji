import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../../", import.meta.url);

test("Task routes use authoritative frontend components and Case detail mounts the panel", async () => {
  const [listPage, detailPage, casePage, list] = await Promise.all([
    source("app/(erp)/tasks/page.tsx"),
    source("app/(erp)/tasks/[taskId]/page.tsx"),
    source("app/(erp)/cases/[caseId]/page.tsx"),
    source("components/tasks/TasksDirectory.tsx"),
  ]);
  assert.match(listPage, /<TasksDirectory \/>/);
  assert.match(detailPage, /<TaskDetailView taskId=\{taskId\} \/>/);
  assert.match(casePage, /<CaseTasksPanel key=\{`\$\{record\.id\}-\$\{record\.recordVersion\}`\} caseId=\{caseId\} \/>/);
  assert.doesNotMatch(list, /previewCaseWorkspaceAdapter|Preview adapter|mock|fetch\(/i);
});

test("Case task panel is collapsed by default and opens the create form on demand", async () => {
  const panel = await source("components/tasks/CaseTasksPanel.tsx");
  assert.match(panel, /useState\(false\)/);
  assert.match(panel, /aria-controls="case-task-content"/);
  assert.match(panel, /aria-controls="case-task-create-form"/);
  assert.match(panel, /const openCreate = useCallback/);
  assert.match(panel, /getTaskAssigneeOptions\(caseId, nextController\.signal\)/);
  assert.match(panel, /assignees\.map\(\(assignee\)/);
  assert.doesNotMatch(panel, /assignees\.filter\(\(assignee\) => assignee\.role === "advisor"\)/);
});

test("Task commands are capability-only and consume server available transitions", async () => {
  const [list, detail, panel, transitions] = await Promise.all([
    source("components/tasks/TasksDirectory.tsx"),
    source("components/tasks/TaskDetailView.tsx"),
    source("components/tasks/CaseTasksPanel.tsx"),
    source("components/tasks/TaskTransitionControls.tsx"),
  ]);
  assert.match(list, /tasks\.read/);
  assert.match(detail, /tasks\.read/);
  assert.match(detail, /tasks\.transition/);
  assert.match(panel, /tasks\.create/);
  assert.match(transitions, /task\.available_transitions\.map/);
  assert.match(transitions, /getTaskAssigneeOptions\(caseId/);
  assert.doesNotMatch(transitions, /ACTIONS_BY_STATE|Next assignee ID|type=["']text["'][^>]*assignee|fetch\(/);
  for (const content of [list, detail, panel, transitions]) {
    assert.doesNotMatch(content, /access\.role|snapshot\.role|capabilitiesByRole|ROLE_(?:CAPABILITIES|NAVIGATION)/);
    assert.doesNotMatch(content, /localStorage|sessionStorage|console\./);
  }
});

test("Task create and transition use sync locks, idempotency attempts and authoritative GET", async () => {
  const [panel, transitions] = await Promise.all([
    source("components/tasks/CaseTasksPanel.tsx"),
    source("components/tasks/TaskTransitionControls.tsx"),
  ]);
  assert.match(panel, /if \(submitting\.current \|\| pending \|\| !canCreate/);
  assert.match(panel, /attempt\.current!\.keyFor\(createTaskFingerprint\(input\)\)/);
  assert.match(panel, /const authoritative = await listTasks\(caseId\)/);
  assert.match(panel, /created\.record_version !== receipt\.record_version/);
  assert.match(panel, /new FormData\(event\.currentTarget\)\.get\("due_local"\)/);
  assert.match(panel, /name="due_local"/);
  assert.match(panel, /onInput=/);
  assert.match(panel, /onBlur=/);
  assert.match(transitions, /if \(submitting\.current \|\| pending \|\| selected === null\) return/);
  assert.match(transitions, /attempt\.current!\.keyFor\(transitionTaskFingerprint\(task\.id, input\)\)/);
  assert.match(transitions, /const authoritative = await getTask\(task\.id\)/);
  assert.match(transitions, /authoritative\.task\.record_version !== receipt\.record_version/);
});

test("Task UI covers truthful states, redaction, accessibility and responsive controls", async () => {
  const [list, detail, panel, transitions, shared] = await Promise.all([
    source("components/tasks/TasksDirectory.tsx"),
    source("components/tasks/TaskDetailView.tsx"),
    source("components/tasks/CaseTasksPanel.tsx"),
    source("components/tasks/TaskTransitionControls.tsx"),
    source("components/tasks/task-ui.tsx"),
  ]);
  for (const state of ["loading", "ready", "unauthenticated", "denied", "unavailable"]) assert.match(list, new RegExp(`["]${state}["]`));
  for (const state of ["success", "validation", "stale", "conflict", "denied", "unavailable"]) assert.match(transitions, new RegExp(`["]${state}["]`));
  assert.match(detail, /result\.audience === "case_workspace"/);
  assert.match(shared, /audience === "case_workspace"/);
  assert.match(shared, /t\("taskUi\.audienceNotice"\)/);
  assert.match((await zhTasks()).audienceNotice, /不包含案件或學生資料/);
  assert.match(panel, /type="datetime-local"/);
  assert.match(transitions, /aria-busy=\{pending\}/);
  assert.match(transitions, /type="checkbox"/);
  assert.match(transitions, /flex flex-col-reverse sm:flex-row/);
  assert.doesNotMatch(`${list}\n${detail}\n${panel}\n${transitions}`, /error\.message|requestId|UUID|raw/i);
});

test("Task detail owns transition success after authoritative refresh without duplicate child status", async () => {
  const [detail, transitions, automatic] = await Promise.all([
    source("components/tasks/TaskDetailView.tsx"),
    source("components/tasks/TaskTransitionControls.tsx"),
    source("components/tasks/AutomaticTaskTransitionControls.tsx"),
  ]);
  assert.match(transitions, /authoritative\.task\.record_version !== receipt\.record_version/);
  assert.match(transitions, /onAuthoritativeChange\(authoritative, "success"\)/);
  assert.match(transitions, /onAuthoritativeChange\(authoritative, "stale"\)/);
  assert.match(transitions, /classifyTaskFailure\(error\) === "not_found"/);
  assert.match(transitions, /onAssignmentEnded\(\)/);
  assert.doesNotMatch(transitions, /resetForm\("success"\)|notice === "success"|任務已更新，內容已重新載入。/);
  assert.match(detail, /const \[transitionOutcome, setTransitionOutcome\]/);
  assert.match(detail, /setTransitionOutcome\(null\)/);
  assert.match(detail, /setTransitionOutcome\(outcome\)/);
  assert.match(detail, /state === "assignment_ended"/);
  assert.match(detail, /"taskUi\.assignmentEndedDetail"/);
  assert.equal((await zhTasks()).assignmentEndedDetail, "此指派已結束，任務已從你的工作清單移除。");
  assert.match(detail, /t\("workUi\.backTasks"\)/);
  assert.match(detail, /<Notice warning=\{transitionOutcome === "stale" \|\| transitionOutcome === "target_pending"\}>/);
  assert.doesNotMatch(`${detail}\n${transitions}`, /inline-callout|field-label|section-detail|form-error/);
  assert.match(detail, /taskUi\.outcome\./);
  assert.equal((await zhTasks()).outcome.manual, "任務已更新，內容已重新載入。");
  assert.match(detail, /canTransition && task\.task_kind === "manual" && task\.available_transitions\.length > 0/);
  assert.match(detail, /task\.task_kind !== "manual"/);
  assert.match(automatic, /completeApplicationTask\(/);
  assert.match(automatic, /classifyTaskFailure\(error\) !== "not_found"/);
  assert.match(automatic, /onAssignmentEnded\(\)/);
  assert.match(automatic, /new FormData\(form\)/);
  assert.match(automatic, /new FormData\(event\.currentTarget\)\.has\("command_confirmed"\)/);
  assert.match(automatic, /name="command_confirmed"/);
  assert.match(automatic, /name="submitted_at"/);
  assert.match(automatic, /name="official_reference"/);
  assert.match(automatic, /new Date\(`\$\{value\}:00\+08:00`\)/);
  assert.match(automatic, /setValidationDetail\("applicationTime"\)/);
  assert.equal((await zhTasks()).auto.validation.applicationTime, "提交時間與核對時間必須是有效且不晚於目前的香港時間。");
  assert.match(automatic, /onInput=\{\(event\) => onChange\("submittedAt", event\.currentTarget\.value\)\}/);
  assert.match(automatic, /onInput=\{\(event\) => onChange\("confirmedAt", event\.currentTarget\.value\)\}/);
  assert.match(automatic, /transitionAutomaticTask\(/);
  assert.doesNotMatch(automatic, /\/api\/v1\/tasks\/\$\{task\.id\}\/transitions["']/);
  assert.match(automatic, /task\.task_kind === "interview_support"/);
  assert.doesNotMatch(automatic, /面試完成記錄尚未開放/);
  assert.match(automatic, /completeInterviewTask\(/);
  assert.match(automatic, /name="coaching_summary"/);
  assert.match(automatic, /submitter_user_id: actorUserId/);
  assert.match(automatic, /target_pending/);
});

test("TASK-01 permanent browser gate is isolated, privacy-safe and complete", async () => {
  const [browser, packageJson] = await Promise.all([
    source("tests/integration/task-01-case-task-workflow-dev-browser.test.ts"),
    source("package.json"),
  ]);
  assert.match(packageJson, /"test:task-01-dev-browser": "node --conditions=react-server --test tests\/integration\/task-01-case-task-workflow-dev-browser\.test\.ts"/);
  for (const contract of [
    "postgres:17.10-alpine3.24",
    "verifyCommittedOneRoleBaseline",
    "seedNeonTestRelease1",
    "launchPersistentContext",
    "client_validation",
    "create_idempotency",
    "create_authoritative_refresh",
    "relogin_persistence",
    "stale_recovery",
    "advisor_transition",
    "founder_read_only",
    "contractor_redaction",
    "denied_roles",
    "browser_log_safety",
  ]) assert.match(browser, new RegExp(contract));
  assert.match(browser, /uncertain_retry_same_key/);
  assert.match(browser, /changed_command_new_key/);
  assert.match(browser, /synchronous_double_post_count/);
  assert.match(browser, /horizontal_overflow/);
  assert.match(browser, /out_of_bounds_controls/);
  assert.match(browser, /overlapping_controls/);
  assert.match(browser, /clipped_text/);
  assert.match(browser, /cleanup\.context_closed/);
  assert.match(browser, /cleanup\.container_removed/);
  assert.doesNotMatch(browser, /console\.(?:log|error)|context\.addCookies|localStorage|sessionStorage/);
});

async function source(path: string): Promise<string> {
  return readFile(new URL(path, root), "utf8");
}

async function zhTasks() {
  return JSON.parse(await readFile(new URL("../../../i18n/zh-TW.json", import.meta.url), "utf8")).taskUi;
}

test("task labels come from both language files", async () => {
  const [zh, en, ...files] = await Promise.all([
    readFile(new URL("../../../i18n/zh-TW.json", import.meta.url), "utf8").then(JSON.parse),
    readFile(new URL("../../../i18n/en.json", import.meta.url), "utf8").then(JSON.parse),
    ...["task-ui.tsx", "TasksDirectory.tsx", "TaskDetailView.tsx", "CaseTasksPanel.tsx", "TaskAssignmentRevocationControl.tsx", "TaskDocumentLinks.tsx",
      "AutomaticTaskTransitionControls.tsx", "TaskDocumentTransferControls.tsx", "TaskTransitionControls.tsx"]
      .map((name) => source(`components/tasks/${name}`)),
  ]);
  const keys = (value: unknown, prefix = ""): string[] => typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`)) : [prefix.slice(0, -1)];
  assert.deepEqual(keys(en.taskUi).sort(), keys(zh.taskUi).sort());
  for (const file of files) assert.doesNotMatch(file, /[一-鿿]/u, "task UI text must live in i18n");
  for (const file of files) assert.doesNotMatch(file, /section-detail|field-label|form-error|inline-callout/);
  const lookup = (language: Record<string, unknown>, key: string) =>
    key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], language);
  const literalKeys = files.flatMap((file) => [...file.matchAll(/\bt\(\s*["'](\w+(?:\.\w+)+)["']/g)].map((match) => match[1]!));
  const dynamicKeys = [
    ...["school_portal", "email", "courier", "in_person", "other"].map((channel) => `taskUi.auto.channel.${channel}`),
    ...["accept", "reject", "reassign", "complete", "completeInterview", "cancel"].map((action) => `taskUi.auto.action.${action}`),
    ...["default", "confirm", "interview", "noTarget", "applicationRequired", "applicationTime", "reference"].map((code) => `taskUi.auto.validation.${code}`),
    ...["uploaded", "rejected", "scanPending", "abandoned", "downloaded", "failed"].map((code) => `taskUi.transfer.notice.${code}`),
    ...["stale", "conflict", "denied", "unavailable"].map((code) => `taskUpdateUi.${code}`),
  ];
  assert.ok(literalKeys.length > 50);
  for (const key of [...literalKeys, ...dynamicKeys]) {
    assert.equal(typeof lookup(zh, key), "string", `zh-TW missing ${key}`);
    assert.equal(typeof lookup(en, key), "string", `en missing ${key}`);
  }
});

test("automatic task and file transfer forms keep the labels the browser gates select by", async () => {
  const zh = await zhTasks();
  const update = JSON.parse(await readFile(new URL("../../../i18n/zh-TW.json", import.meta.url), "utf8")).taskUpdateUi;
  assert.equal(update.submit, "確認更新");
  assert.equal(zh.auto.interview.completedAt, "完成時間");
  assert.equal(zh.auto.interview.method, "面試方式");
  assert.equal(zh.auto.interview.summary, "輔導摘要");
  assert.equal(zh.transfer.upload, "上傳文件");
  assert.equal(zh.transfer.download, "下載文件");
  assert.equal(zh.transfer.notice.uploaded, "文件已上傳並通過檢查。");
  const [automatic, transfer] = await Promise.all([
    source("components/tasks/AutomaticTaskTransitionControls.tsx"),
    source("components/tasks/TaskDocumentTransferControls.tsx"),
  ]);
  for (const id of ["automatic-task-action-", "automatic-task-reason-", "automatic-task-assignee-", "task-evidence-reference-"]) assert.match(automatic, new RegExp(id));
  for (const name of ["command_confirmed", "submitted_at", "confirmed_at", "checklist_complete", "no_reference_declared", "completed_at", "interview_method", "coaching_summary"]) {
    assert.match(automatic, new RegExp(`name="${name}"`));
  }
  assert.match(transfer, /<Notice warning=\{notice === 'rejected' \|\| notice === 'failed' \|\| notice === 'invalid'\}>/);
});

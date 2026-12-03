import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { withZhCopy } from "../helpers/zh-source.ts";

import {
  capabilityForPath,
  decodeWorkspaceAuth,
  defaultWorkspacePath,
  isContractorWorkspace,
  isReleaseOneInternalRole,
  nicknameInitial,
  visibleWorkspaceNavigation,
} from "../../../components/layout/workspace-navigation.ts";

test("navigation is derived from server capabilities and contractor is tasks-only", () => {
  const contractor = ["tasks.read"] as const;
  assert.deepEqual(visibleWorkspaceNavigation(contractor).map((item) => item.href), ["/tasks"]);
  assert.equal(isContractorWorkspace(contractor), true);
  assert.equal(defaultWorkspacePath(contractor), "/tasks");
  assert.equal(capabilityForPath("/today"), "today.read");
});

test("combination capabilities expose the union without using role in the browser", () => {
  const capabilities = ["today.read", "cases.read", "access.manage"] as const;
  assert.deepEqual(visibleWorkspaceNavigation(capabilities).map((item) => item.href), ["/today", "/cases", "/admin/access"]);
  assert.equal(isContractorWorkspace(capabilities), false);
});

test("workspace auth accepts the complete server capability vocabulary", () => {
  const auth = decodeWorkspaceAuth({
    user_id: "51000000-0000-4000-8000-000000000101",
    organization_id: "51000000-0000-4000-8000-000000000001",
    nickname: "小天",
    role: "founder",
    capabilities: [
      "cases.create",
      "cases.assessments.read",
      "students.profiles.manage",
      "documents.upload",
      "today.read",
    ],
  });
  assert.deepEqual(auth.capabilities, [
    "cases.create",
    "cases.assessments.read",
    "students.profiles.manage",
    "documents.upload",
    "today.read",
  ]);
  assert.equal(auth.nickname, "小天");
});

test("workspace avatar uses the first nickname character with a neutral fallback", () => {
  assert.equal(nicknameInitial("小天"), "小");
  assert.equal(nicknameInitial(" Alice "), "A");
  assert.equal(nicknameInitial("😀 Tester"), "😀");
  assert.equal(nicknameInitial("   "), "?");
  assert.equal(nicknameInitial(null), "?");
});

test("Data Reviewer remains outside Release 1 entrypoints", () => {
  assert.equal(isReleaseOneInternalRole("data_reviewer"), false);
  assert.equal(isReleaseOneInternalRole("founder"), true);
});

test("ERP shell keeps Portal independent and excludes Release 1 billing/crawler entrypoints", async () => {
  const appFrame = await readFile(new URL("../../../components/layout/AppFrame.tsx", import.meta.url), "utf8");
  const navigation = await readFile(new URL("../../../components/layout/TopBar.tsx", import.meta.url), "utf8");
  assert.match(appFrame, /isExternalPortal/);
  assert.match(appFrame, /EXCLUDED_INTERNAL_PREFIXES/);
  assert.match(appFrame, /requiredCapability/);
  assert.match(navigation, /visibleWorkspaceNavigation/);
  assert.doesNotMatch(navigation, /RELEASE_ONE_NAVIGATION_PLACEHOLDERS/);
  assert.doesNotMatch(navigation, /href=.*platform\/billing/);
  assert.doesNotMatch(navigation, /href=.*admin\/crawler/);
});

test("Today consumes the typed v1 client rather than preview case data", async () => {
  const today = withZhCopy(await readFile(new URL("../../../app/(erp)/today/page.tsx", import.meta.url), "utf8"));
  assert.match(today, /requestApi/);
  assert.match(today, /\/api\/v1\/dashboard\/cases/);
  assert.match(today, /loading: \['正在載入今日工作'/);
  assert.match(today, /unavailable: \['今日工作暫時無法使用'/);
  assert.doesNotMatch(today, /previewCaseWorkspaceAdapter/);
});

test("Today shows the metrics filter before panel navigation", async () => {
  const today = withZhCopy(await readFile(new URL("../../../app/(erp)/today/page.tsx", import.meta.url), "utf8"));

  assert.match(today, /<Chips\s+label="工作摘要"/);
  assert.match(today, /onChange=\{v => onFocus\(v as TodayFocus\)\}/);
  assert.match(today, /focus === 'tasks'/);
  assert.match(today, /focus === 'notifications'/);
  assert.match(today, /<Link href=\{view\.href\} className="ui-link">查看全部/);
  assert.doesNotMatch(today, /<Metric href=/);
});

test("AppFrame shows the checking state only before the first auth result", async () => {
  const frame = await readFile(new URL("../../../components/layout/AppFrame.tsx", import.meta.url), "utf8");
  const effect = frame.slice(frame.indexOf("useEffect(() => {"), frame.indexOf("}, [bypassAuth, pathname, router])"));
  assert.ok(effect.length > 0);
  assert.doesNotMatch(effect, /setAuthState\(\{ status: 'checking' \}\)/, "navigation must not tear down the signed-in page");
  assert.match(effect, /setAuthState\(\{ status: 'unauthenticated' \}\)/);
  assert.match(effect, /transient && current\.status === 'authenticated' \? current :/);
  assert.match(effect, /const transient = !\(error instanceof ApiClientError\) \|\| error\.status >= 500 \|\| error\.status === 429/);
});

test("browser tab title names the current section in the chosen language", async () => {
  const { pageTitleKeyForPath } = await import("../../../components/layout/workspace-navigation.ts");
  assert.equal(pageTitleKeyForPath("/students"), "nav.studentsAndGuardians");
  assert.equal(pageTitleKeyForPath("/students/deletion-requests"), "nav.studentsAndGuardians");
  assert.equal(pageTitleKeyForPath("/cases/123/documents"), "nav.cases");
  assert.equal(pageTitleKeyForPath("/admin/email/templates"), "nav.emailTemplates");
  assert.equal(pageTitleKeyForPath("/referral-sources/abc"), "referralUi.title");
  assert.equal(pageTitleKeyForPath("/portal/workspace"), "portalUi.progress");
  assert.equal(pageTitleKeyForPath("/somewhere-else"), null);
  const frame = await readFile(new URL("../../../components/layout/AppFrame.tsx", import.meta.url), "utf8");
  assert.match(frame, /document\.title = key \? `\$\{t\(key\)\} · \$\{brand\}` : brand/);
  assert.match(frame, /\[pathname, t, i18n\.language\]/);
  const layout = await readFile(new URL("../../../app/layout.tsx", import.meta.url), "utf8");
  const metadata = layout.slice(layout.indexOf("export const metadata"), layout.indexOf("}", layout.indexOf("export const metadata")));
  assert.doesNotMatch(metadata, /\btitle:/, "a static metadata title would override the per-section title after load");
});

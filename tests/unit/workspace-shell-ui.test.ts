import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);

test("workspace uses responsive top navigation instead of a sidebar", async () => {
  const frame = await source("components/layout/AppFrame.tsx");
  const bar = await source("components/layout/TopBar.tsx");
  const styles = await source("components/ui/standard.css");
  assert.match(frame, /<TopBar auth=\{auth\}/);
  assert.doesNotMatch(frame, /<Sidebar/);
  assert.match(bar, /<nav className="ui-nav"/);
  assert.match(bar, /aria-current=\{active\(item\)/);
  assert.match(styles, /flex-wrap: wrap/);
  assert.match(styles, /@media/);
  // The admin menu must not float off-screen when the nav wraps on a phone.
  assert.match(styles, /@media \(max-width:1000px\) \{\s*\.ui-admin\[open\] \{ flex-basis:100%; \}\s*\.ui-admin\[open\]>div \{ position:static;/);
});

test("workspace navigation is registry-backed, capability-only and fail-closed", async () => {
  const bar = await source("components/layout/TopBar.tsx");
  assert.match(bar, /visibleWorkspaceNavigation\(effectiveAuth\?\.capabilities \?\? \[\]\)/);
  assert.match(bar, /items\.filter\(item => !item\.href\.startsWith\('\/admin\/'\)\)/);
  assert.match(bar, /items\.filter\(item => item\.href\.startsWith\('\/admin\/'\)\)/);
  assert.match(bar, /regular\.map/);
  assert.match(bar, /admin\.map/);
  assert.match(bar, /requestApi\(\{ path: '\/api\/v1\/auth\/me'/);
  assert.doesNotMatch(bar, /workspaceCapabilitiesForRole|BOOTSTRAP_WORKSPACE_CAPABILITIES_BY_ROLE|NAVIGATION_REGISTRY/);
  assert.doesNotMatch(bar, /\/admin\/knowledge|\/api\/auth\/me|\.email\b/);
});

test("notification and account controls expose bounded real actions", async () => {
  const sourceText = await source("components/layout/TopBar.tsx");

  assert.match(sourceText, /href="\/notifications"/);
  assert.match(sourceText, /aria-label=\{t\('layout\.notifications'\)\}/);
  assert.equal(JSON.parse(await readFile(new URL("../../i18n/zh-TW.json", import.meta.url), "utf8")).layout.notifications, "通知");
  assert.match(sourceText, /unreadCount\(\)/);
  assert.match(sourceText, /href="\/profile"/);
  assert.match(sourceText, /nicknameInitial\(effectiveAuth\.nickname\)/);
  assert.doesNotMatch(sourceText, /openMenu|帳戶選單|workspace-notifications|role="menuitem"/);
});

test("language toggle updates the translated shell and document language", async () => {
  const provider = await source("lib/i18n-provider.tsx");
  const topBar = await source("components/layout/TopBar.tsx");
  const zh = JSON.parse(await source("i18n/zh-TW.json")) as Record<string, unknown>;
  const en = JSON.parse(await source("i18n/en.json")) as Record<string, unknown>;

  assert.match(provider, /document\.documentElement\.lang/);
  assert.match(provider, /catch \{[\s\S]*Language switching remains available/);
  assert.match(topBar, /t\('ui\.brand'\)/);
  assert.match(topBar, /t\(item\.labelKey\)/);
  assert.match(topBar, /useLangToggle\(\)/);
  assert.deepEqual(Object.keys(requiredRecord(zh.layout)).sort(), Object.keys(requiredRecord(en.layout)).sort());
  assert.deepEqual(Object.keys(requiredRecord(zh.nav)).sort(), Object.keys(requiredRecord(en.nav)).sort());
});

async function source(path: string): Promise<string> {
  return readFile(new URL(path, root), "utf8");
}

function requiredRecord(value: unknown): Record<string, unknown> {
  assert.equal(typeof value, "object");
  assert.notEqual(value, null);
  assert.equal(Array.isArray(value), false);
  return value as Record<string, unknown>;
}

test("every workspace page offers sign-out from the top bar", async () => {
  const topBar = await source("components/layout/TopBar.tsx");
  assert.match(topBar, /<a href="\/api\/v1\/auth\/logout" className="ui-button ui-weak">\{t\('layout\.logout'\)\}<\/a>/);
  const zh = JSON.parse(await source("i18n/zh-TW.json")) as { layout: { logout: string } };
  assert.equal(zh.layout.logout, "登出");
});

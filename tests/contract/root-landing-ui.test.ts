import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("root landing has one server redirect owner and preserves session and capability checks", async () => {
  const root = await readFile("app/page.tsx", "utf8");
  const frame = await readFile("components/layout/AppFrame.tsx", "utf8");
  assert.match(root, /cookies\(\)/);
  assert.match(root, /if \(!secret\) redirect\("\/login"\)/);
  assert.match(root, /resolveRequestAccessContext\(\{ cookieSecret: secret \}\)/);
  assert.match(root, /workspaceCapabilities\.includes\("today.read"\) \? "\/today" : "\/tasks"/);
  assert.match(root, /REQUEST_ACCESS_UNAUTHENTICATED/);
  assert.match(root, /REQUEST_ACCESS_FORBIDDEN/);
  assert.match(frame, /isRootLanding = pathname === '\/'/);
  assert.match(frame, /bypassAuth = isRootLanding/);
  assert.match(frame, /if \(isRootLanding \|\| isNotFound/);
  assert.doesNotMatch(frame, /if \(pathname === '\/'\) router\.replace/);
  assert.match(frame, /requiredCapability && !hasWorkspaceCapability/);
});

test("public 404 and denied portal have bounded translated presentation without granting access", async () => {
  const notFound = await readFile("app/not-found.tsx", "utf8");
  const portal = await readFile("app/(erp)/cases/[caseId]/access/page.tsx", "utf8");
  const frame = await readFile("components/layout/AppFrame.tsx", "utf8");
  assert.match(notFound, /StatePage/);
  // "/" sends each role to its own landing page (Today or Tasks), so L3 and contractors are not sent to a page they cannot open.
  assert.match(notFound, /href="\/"/);
  assert.match(portal, /canManage = state === 'empty' \|\| state === 'ready'/);
  assert.match(portal, /canManage && <Card>/);
  assert.match(portal, /state !== 'denied' && rawSecretOnce && <Card/);
  assert.match(portal, /canManage && grants.length > 0 && <SystemData/);
  const controller = await readFile("components/portal/access-controller.ts", "utf8");
  assert.match(controller, /response.status === 401 \|\| response.status === 403/);
  assert.match(portal, /controller.clearSecret\(\)/);
  assert.match(frame, /href=\{defaultWorkspacePath\(auth.capabilities\)\}/);
  for (const language of ["zh-TW", "en"]) {
    const dictionary = JSON.parse(await readFile(`i18n/${language}.json`, "utf8"));
    assert.ok(dictionary.shellState.deniedDetail);
    assert.ok(dictionary.portalAccessUi.secretTitle);
    assert.doesNotMatch(dictionary.shellState.deniedDetail, /Contractor/);
  }
});

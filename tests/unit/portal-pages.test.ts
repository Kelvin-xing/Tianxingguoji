import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);

test("portal pages cover bounded operational states without forbidden capabilities", async () => {
  const access = await readFile(new URL("app/(portal)/portal/access/page.tsx", root), "utf8");
  const workspace = await readFile(new URL("app/(portal)/portal/workspace/page.tsx", root), "utf8");
  const internal = await readFile(new URL("app/(erp)/cases/[caseId]/access/page.tsx", root), "utf8");
  const controller = await readFile(new URL("components/portal/access-controller.ts", root), "utf8");
  const source = `${access}\n${workspace}\n${internal}\n${controller}`;

  for (const state of ["loading", "empty", "denied", "expired", "unavailable"]) {
    assert.match(source, new RegExp(`[\"']${state}[\"']`));
  }
  assert.match(source, /rawSecretOnce/);
  const zh = JSON.parse(await readFile(new URL("i18n/zh-TW.json", root), "utf8"));
  assert.match(zh.portalAccessUi.secretTitle, /只顯示一次/);
  assert.match(internal, /canManage && <Card>/);
  assert.match(internal, /state === 'empty' \|\| state === 'ready'/);
  assert.match(source, /cache:\s*["']no-store["']/);
  for (const forbidden of ["document download", "export case", "edit case", "internal note"]) {
    assert.equal(source.toLowerCase().includes(forbidden), false, forbidden);
  }
});

test("AppFrame excludes every portal path from internal authentication and navigation", async () => {
  const source = await readFile(new URL("components/layout/AppFrame.tsx", root), "utf8");
  assert.match(source, /pathname\.startsWith\(['"]\/portal(?:\/|['"])/);
  assert.match(source, /isExternalPortal/);
  assert.match(source, /<main[^>]*>\{children\}<\/main>/);
});

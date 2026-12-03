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

test("internal access cards name the guardian and keep the fingerprint in system data", async () => {
  const internal = await readFile(new URL("app/(erp)/cases/[caseId]/access/page.tsx", root), "utf8");
  const zh = JSON.parse(await readFile(new URL("i18n/zh-TW.json", root), "utf8"));
  const en = JSON.parse(await readFile(new URL("i18n/en.json", root), "utf8"));
  const card = internal.slice(internal.indexOf('data-testid="portal-grant"'), internal.indexOf("<SystemData>"));
  assert.match(card, /grant\.display_name/);
  assert.match(card, /portalAccessUi\.guardianUnavailable/);
  assert.equal(card.includes("grant.fingerprint"), false);
  assert.match(internal.slice(internal.indexOf("<SystemData>")), /grant\.fingerprint/);
  assert.equal(/guardian\.relationship_type\}/.test(internal), false, "raw relationship codes must not be shown");
  assert.deepEqual(Object.keys(en.guardianRelationshipType).sort(), Object.keys(zh.guardianRelationshipType).sort());
  for (const key of ["guardianUnavailable", "relationshipFallback"]) {
    assert.ok(zh.portalAccessUi[key] && en.portalAccessUi[key], key);
  }
});

test("rotating or revoking a parent's portal access asks first", async () => {
  const page = await readFile(new URL("app/(erp)/cases/[caseId]/access/page.tsx", root), "utf8");
  for (const action of ["rotate", "revoke"]) {
    const line = page.split("\n").find((item) => item.includes(`controller.${action}(grant)`)) ?? "";
    assert.match(line, /^\s*<ConfirmButton /, `${action} must go through ConfirmButton`);
    assert.ok(line.includes(`confirmation={t('portalAccessUi.${action}Confirm')}`));
  }
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const PAGE = new URL("../../app/(erp)/platform/billing/page.tsx", import.meta.url);

test("platform billing page remains retired under BR-003", async () => {
  const source = await readFile(PAGE, "utf8");
  // BR-003 excludes billing from Release 1; preserve the closed entry.
  assert.match(source, /notFound\(\)/);
  assert.doesNotMatch(source, /fetch\(|requestApi|<form|<button/);
});

test("platform billing page contains no prohibited billing or tenant controls", async () => {
  const source = (await readFile(PAGE, "utf8")).toLowerCase();
  for (const forbidden of ["invoice", "calculate amount", "generate notice", "approve notice", "send notice", "delivery", "manual receipt", "drill-down", "activate tenant"]) {
    assert.equal(source.includes(forbidden), false, forbidden);
  }
  assert.doesNotMatch(source, /(?:href|onclick|aria-label|title)[^\n>]*export/);
  assert.doesNotMatch(source, />\s*export\s*</);
});

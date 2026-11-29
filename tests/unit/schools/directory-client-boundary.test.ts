import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { NAVIGATION_REGISTRY } from "../../../components/layout/navigation-registry.ts";
import { WORKSPACE_NAVIGATION } from "../../../components/layout/workspace-navigation.ts";

test("new directory is the only school navigation and client", async () => {
  const client = await readFile("modules/schools/client.ts", "utf8");
  const page = await readFile("app/(erp)/school-directory/page.tsx", "utf8");
  assert.match(client, /manual-directory-client/);
  assert.doesNotMatch(client, /crawler|provisional|resolved-client|change-command/);
  assert.match(page, /listManualDirectory/);
  assert.equal(NAVIGATION_REGISTRY.find(item => item.labelKey === "nav.schoolData")?.requiredCapability, "school_directory.manage");
  assert.equal(WORKSPACE_NAVIGATION.find(item => item.labelKey === "nav.schoolData")?.capability, "school_directory.manage");
});

test("retired school routes are absent while current case and today routes remain", () => {
  for (const path of ["schools", "schools/[schoolId]", "admin/schools", "admin/crawler", "selector", "dashboard"]) {
    assert.equal(existsSync(`app/(erp)/${path}/page.tsx`), false, path);
    assert.equal(existsSync(`app/(erp)/${path}/loading.tsx`), false, path);
  }
  for (const path of ["app/api/crawler/config/route.ts", "app/api/v1/schools/route.ts", "app/api/v1/test-fixtures/schools/route.ts", "modules/schools/infrastructure/crawler/db.ts"]) assert.equal(existsSync(path), false, path);
  for (const path of ["app/api/v1/schools/options/route.ts", "app/api/v1/dashboard/cases/route.ts", "app/api/cases/route.ts", "app/api/cases/options/route.ts"]) assert.equal(existsSync(path), true, path);
});

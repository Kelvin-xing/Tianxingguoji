import assert from "node:assert/strict";
import test from "node:test";
import { installProductionReference } from "../../../scripts/db/install-production-reference.ts";
import { loadSchemaModules } from "../../../scripts/db/k12-reference.ts";

test("installation uses all four production-approved K12 modules", async () => {
  const modules = await loadSchemaModules();
  assert.equal(modules.length, 4);
  assert.ok(modules.every(m => m.fields.length && m.productionEnabled && m.catalogueStatus === "approved"));
});

test("reference installer rejects unrelated hosts before connecting", async () => {
  await assert.rejects(installProductionReference({
    APP_ENV: "production", NODE_ENV: "production", ONE_ROLE_BASELINE_EXPECTED_DATABASE: "tianxing",
    ONE_ROLE_BASELINE_DATABASE_URL: "postgresql://tianxing_app:fixture@example.invalid:5432/tianxing",
  }));
});

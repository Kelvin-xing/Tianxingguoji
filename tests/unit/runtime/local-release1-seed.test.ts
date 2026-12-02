import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  readLocalRelease1SeedTarget,
} from "../../../scripts/db/seed-local-release1.ts";

const ownerUrl = "postgresql://tianxing_app:tianxing-local-app-only@127.0.0.1:5432/tianxing";
const applicationUrl = "postgresql://tianxing_app:tianxing-local-app-only@127.0.0.1:5432/tianxing";

test("uses the same canonical one-role URL for baseline owner and runtime", () => {
  assert.deepEqual(readLocalRelease1SeedTarget(environment()), {
    ownerConnectionString: ownerUrl,
    runtimeConnectionString: applicationUrl,
  });
});

test("requires the one-role baseline marker and never alters a database role", async () => {
  const source = await readFile("scripts/db/seed-local-release1.ts", "utf8");
  assert.match(source, /ONE_ROLE_MARKER_SCHEMA/);
  assert.doesNotMatch(source, /CREATE\s+ROLE|ALTER\s+ROLE|pg_has_role/i);
});

test("v72 local seed cannot read or populate retired schools", async () => {
  const source = await readFile("scripts/db/seed-local-release1.ts", "utf8");
  assert.doesNotMatch(source, /schools_schools|schools_snapshots|schools_snapshot_records/);
});

function environment(): Record<string, string> {
  return {
    APP_ENV: "development",
    APP_RUNTIME_MODE: "local-synthetic",
    AUTH_MODE: "database-test",
    NODE_ENV: "development",
    ONE_ROLE_BASELINE_EXPECTED_DATABASE: "tianxing",
    ONE_ROLE_BASELINE_DATABASE_URL: ownerUrl,
    LOCAL_SYNTHETIC_DATABASE_URL:
      applicationUrl,
    LOCAL_SYNTHETIC_LOCALSTACK_ENDPOINT: "http://127.0.0.1:4566",
    LOCAL_SYNTHETIC_AWS_REGION: "ap-east-1",
    LOCAL_SYNTHETIC_S3_BUCKET: "tianxing-local-documents",
    LOCAL_SYNTHETIC_SQS_QUEUE: "tianxing-local-document-scan",
    LOCAL_SYNTHETIC_SQS_DLQ: "tianxing-local-document-scan-dlq",
    LOCAL_SYNTHETIC_CLAMAV_HOST: "127.0.0.1",
    LOCAL_SYNTHETIC_CLAMAV_PORT: "3310",
    LOCAL_SYNTHETIC_DEPENDENCY_TIMEOUT_MS: "2000",
  };
}

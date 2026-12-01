import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

test("retired reconstruction entry remains closed after fe961a4", () => {
  const source = readFileSync(
    resolve(process.cwd(), "app/(erp)/cases/reconstructions/new/page.tsx"),
    "utf8",
  );
  // Merged Release 1 boundary commit fe961a4 retired this entry.
  assert.match(source, /notFound\(\)/);
  assert.doesNotMatch(source, /fetch\(|<form|pilot_reference|idempotency-key/);
});

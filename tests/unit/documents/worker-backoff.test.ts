import test from "node:test";
import assert from "node:assert/strict";
import { pollDocumentWorker } from "../../../workers/document-worker.ts";
test("worker continues polling after database failures and resets its bounded delay after recovery", async () => {
  let calls = 0;
  const sleeps: number[] = [];
  await pollDocumentWorker(() => calls === 9, async () => {
    if (++calls !== 7) throw new Error("synthetic database fault");
  }, async ms => { sleeps.push(ms); });
  assert.deepEqual(sleeps,[5000,10000,20000,40000,60000,60000,5000,10000]);
});

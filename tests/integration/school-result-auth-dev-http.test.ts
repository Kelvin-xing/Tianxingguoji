import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import test from 'node:test';
import { createIsolatedAppDirectory, reserveLoopbackPort, startNextDev, waitForNextDev, stopNextDev } from './trial-member-browser-assertions.ts';

test('school outcome route rejects anonymous calls before database or idempotency processing', { timeout: 90_000 }, async () => {
  const directory = await createIsolatedAppDirectory();
  const port = await reserveLoopbackPort();
  const base = `http://127.0.0.1:${port}`;
  const server = startNextDev(directory, port, 'postgresql://synthetic:synthetic@127.0.0.1:1/synthetic', base);
  try {
    await waitForNextDev(base, server);
    for (const key of [null, 'synthetic-outcome-auth']) {
      const response = await fetch(`${base}/api/v1/cases/${randomUUID()}/school-targets/${randomUUID()}/outcomes`, {
        method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: '{}',
      });
      assert.equal(response.status, 401);
      assert.equal((await response.json()).error.code, 'UNAUTHENTICATED');
    }
  } finally { await stopNextDev(server); await rm(directory, { recursive: true, force: true }); }
});

import assert from 'node:assert/strict';
import test from 'node:test';

// Explicit opt-in, fixed loopback destination, existing synthetic accounts only.
const enabled = process.env.RUN_UI_LOCAL_FILTER === '1';
const base = 'http://localhost:3000';
type Student = { id: string; displayName: string; status: string; contactEmail?: string | null; contactPhone?: string | null };
async function login(email: string) {
  const response = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password: '123456' }),
  });
  assert.equal(response.status, 303);
  const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  assert.ok(cookie);
  return cookie;
}
async function list(cookie: string, query = ''): Promise<Student[]> {
  const response = await fetch(`${base}/api/v1/students${query}`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return (await response.json()).data.students;
}
test('local Student API filters within the existing advisor visibility', { skip: !enabled }, async t => {
  const l1 = await login('l1@local.invalid');
  const advisor = await login('l2-international@local.invalid');
  const visible = await list(advisor);
  const all = await list(l1);
  const own = visible.find(item => item.id === '51000000-0000-4000-8000-000000000601');
  assert.ok(own, 'Existing international synthetic student is required; do not create data.');
  const detailResponse = await fetch(`${base}/api/v1/students/${own.id}`, { headers: { cookie: advisor } });
  assert.equal(detailResponse.status, 200);
  const detail = (await detailResponse.json()).data.student as Student;
  for (const field of ['displayName', 'contactEmail', 'contactPhone'] as const) {
    await t.test(`search hits existing ${field}`, async () => {
      assert.ok(detail[field], `Existing ${field} prerequisite missing.`);
      const hits = await list(advisor, `?q=${encodeURIComponent(detail[field]!)}`);
      assert.ok(hits.some(item => item.id === own.id));
      assert.ok(hits.every(item => visible.some(v => v.id === item.id)));
    });
  }
  await t.test('unmatched search is empty', async () => {
    assert.deepEqual(await list(advisor, '?q=synthetic-no-match-20261127-xyz'), []);
  });
  await t.test('active and pending status filtering', async () => {
    for (const status of ['active', 'pending_delete']) {
      const hits = await list(advisor, `?status=${status}`);
      assert.deepEqual(hits.map(x => x.id), visible.filter(x => x.status === status).map(x => x.id));
    }
  });
  await t.test('search cannot reveal another category student', async () => {
    const hidden = all.find(item => item.id === '51000000-0000-4000-8000-000000000602');
    assert.ok(hidden);
    assert.ok(!visible.some(item => item.id === hidden.id));
    const hits = await list(advisor, `?q=${encodeURIComponent(hidden.displayName)}`);
    assert.ok(!hits.some(item => item.id === hidden.id));
    assert.ok(hits.every(item => visible.some(v => v.id === item.id)));
  });
  await t.test('deleted is not an accepted business filter', async () => {
    const response = await fetch(`${base}/api/v1/students?status=deleted`, { headers: { cookie: advisor } });
    assert.equal(response.status, 422);
  });
});

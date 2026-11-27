import assert from 'node:assert/strict';
import test from 'node:test';

// Explicit opt-in; existing synthetic accounts and loopback only. No fixture writes.
const enabled = process.env.RUN_TODAY_LOCAL === '1';
const base = 'http://localhost:3000';
async function login(name: string) {
  const response = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: `${name}@local.invalid`, password: '123456' }),
  });
  assert.equal(response.status, 303);
  return response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
}
async function get(cookie: string, path: string) {
  const response = await fetch(`${base}${path}`, { headers: { cookie } });
  assert.equal(response.status, 200, path);
  return (await response.json()).data;
}
test('today uses the existing case/task scopes for all four synthetic trial accounts', { skip: !enabled }, async t => {
  for (const [name, expectedCases] of [
    ['l1', ['LOCAL-TRIAL-INTERNATIONAL', 'LOCAL-TRIAL-LOCAL']],
    ['l2-international', ['LOCAL-TRIAL-INTERNATIONAL']],
    ['l2-local', ['LOCAL-TRIAL-LOCAL']], ['l3', []],
  ] as const) {
    await t.test(name, async () => {
      const cookie = await login(name);
      const beforeRead = Date.now();
      const dashboard = await get(cookie, '/api/v1/dashboard/cases');
      assert.ok(dashboard.source_captured_at_ms >= beforeRead - 1000 && dashboard.source_captured_at_ms <= Date.now() + 1000, 'Live capture time must reflect this read, even when cases have not been edited today.');
      const tasks = await get(cookie, '/api/v1/tasks');
      assert.deepEqual(dashboard.cases.map((item: { summary: { case_number: string } }) => item.summary.case_number).sort(), [...expectedCases].sort());
      assert.deepEqual(dashboard.visible_tasks.map((task: { id: string }) => task.id).sort(), tasks.tasks.map((task: { id: string }) => task.id).sort());
      assert.ok(tasks.tasks.length > 0, 'Existing synthetic task prerequisite missing.');
      for (const task of tasks.tasks) {
        const detail = await get(cookie, `/api/v1/tasks/${task.id}`);
        assert.equal(detail.task.current_assignment.assignee_label, 'Local trial l3');
        assert.equal(dashboard.visible_tasks.find((row: { id: string }) => row.id === task.id).assignee_label, 'Local trial l3');
      }
      if (name === 'l3') {
        assert.equal(dashboard.audience, 'assigned_task');
        const me = await get(cookie, '/api/v1/auth/me');
        for (const task of tasks.tasks) {
          assert.equal(task.current_assignment.assignee_user_id, me.user_id);
          assert.equal('case_id' in task, false);
        }
        for (const task of dashboard.visible_tasks) {
          assert.deepEqual(Object.keys(task).sort(), ['id', 'title', 'due_at', 'state', 'assignee_label'].sort());
        }
        assert.equal(JSON.stringify(dashboard).includes('blocker_count'), false);
        assert.equal(JSON.stringify(dashboard).includes('student_display_name'), false);
      } else {
        for (const task of tasks.tasks) assert.ok(expectedCases.includes(task.case_number as never));
      }
    });
  }
});

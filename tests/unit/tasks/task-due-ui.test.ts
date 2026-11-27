import assert from 'node:assert/strict';
import test from 'node:test';
import { taskDueLabel } from '../../../components/tasks/task-due.ts';
const now = new Date('2026-11-27T15:00:00Z');
test('due hints distinguish overdue, today and tomorrow in Hong Kong time', () => {
  assert.equal(taskDueLabel('2026-11-27T14:59:00Z', 'assigned', now), 'overdue');
  assert.equal(taskDueLabel('2026-11-27T15:59:00Z', 'accepted', now), 'dueToday');
  assert.equal(taskDueLabel('2026-11-27T16:00:00Z', 'assigned', now), null);
});
test('completed or cancelled tasks and invalid dates do not acquire a due warning', () => {
  for (const state of ['completed', 'cancelled', 'approved', 'rejected']) {
    assert.equal(taskDueLabel('2026-11-26T00:00:00Z', state, now), null);
  }
  assert.equal(taskDueLabel('not-a-date', 'assigned', now), null);
});

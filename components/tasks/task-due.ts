/** Due hints use the existing due timestamp in the business display timezone. */
export function taskDueLabel(dueAt: string, state: string, now = new Date()): 'overdue' | 'dueToday' | null {
  if (['completed', 'approved', 'cancelled', 'rejected'].includes(state)) return null;
  const due = new Date(dueAt);
  if (!Number.isFinite(due.getTime())) return null;
  if (due.getTime() < now.getTime()) return 'overdue';
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' });
  return date.format(due) === date.format(now) ? 'dueToday' : null;
}

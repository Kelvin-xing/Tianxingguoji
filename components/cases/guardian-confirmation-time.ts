/** Keep milliseconds: truncating an approval's second can put confirmation before it. */
export function guardianConfirmationDefault(approvedAt: string, nowMs = Date.now()): string {
  const date = new Date(Math.max(nowMs, Date.parse(approvedAt)));
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 23);
}
export function guardianConfirmationTimeError(value: string, approvedAt: string, nowMs = Date.now()): string | null {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return 'caseFlow.timeInvalid';
  if (time < Date.parse(approvedAt)) return 'caseFlow.timeEarly';
  if (time > nowMs) return 'caseFlow.timeFuture';
  return null;
}

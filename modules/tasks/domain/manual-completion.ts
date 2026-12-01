/** BR-037 v71 adds content validation, not a transition-matrix change. */
export function requiresManualCompletionNote(taskKind: string, to: string): boolean {
  return taskKind === "manual" && to === "completed";
}
export function hasManualCompletionNote(reason: unknown): reason is string {
  return typeof reason === "string" && reason.trim().length > 0;
}

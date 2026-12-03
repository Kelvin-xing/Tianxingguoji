import { requestApi } from "../../lib/api/client.ts";

/** Browser client for the school advisor notes routes (Schools contract §9.1, BR-051 v73). */
export interface SchoolNote {
  readonly id: string;
  readonly body: string;
  readonly pinned: boolean;
  readonly authorDisplayName: string;
  readonly createdAt: string;
  readonly editedAt: string | null;
  readonly recordVersion: number;
  readonly canEdit: boolean;
  readonly canDelete: boolean;
  readonly canPin: boolean;
}
export interface SchoolNotesView {
  readonly items: readonly SchoolNote[];
  readonly canCreate: boolean;
  readonly pinnedLimit: number;
}
export const SCHOOL_NOTE_MAX_LENGTH = 2000;

const base = (schoolId: string) => `/api/v1/school-directory/${encodeURIComponent(schoolId)}/notes` as const;
const one = (schoolId: string, noteId: string) => `${base(schoolId)}/${encodeURIComponent(noteId)}` as const;

export function listSchoolNotes(schoolId: string, signal?: AbortSignal) {
  return requestApi({ path: base(schoolId), signal }, decodeView);
}
export function createSchoolNote(schoolId: string, body: string, idempotencyKey: string) {
  return requestApi({ path: base(schoolId), method: "POST", body: { body }, idempotencyKey }, decodeNote);
}
export function updateSchoolNote(schoolId: string, note: SchoolNote, change: { readonly body: string } | { readonly pinned: boolean }, idempotencyKey: string) {
  return requestApi({ path: one(schoolId, note.id), method: "PATCH", body: { ...change, expected_record_version: note.recordVersion }, idempotencyKey }, decodeNote);
}
export function deleteSchoolNote(schoolId: string, note: SchoolNote, idempotencyKey: string) {
  return requestApi({ path: one(schoolId, note.id), method: "DELETE", body: { expected_record_version: note.recordVersion }, idempotencyKey }, value => {
    const row = record(value);
    if (row.id !== note.id || row.deleted !== true) throw new TypeError("Invalid school note receipt.");
    return note.id;
  });
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError("Invalid school notes response.");
  return value as Record<string, unknown>;
}
export function decodeNote(value: unknown): SchoolNote {
  const row = record(value);
  if (typeof row.id !== "string" || typeof row.body !== "string" || typeof row.pinned !== "boolean"
    || typeof row.author_display_name !== "string" || typeof row.created_at !== "string"
    || (row.edited_at !== null && typeof row.edited_at !== "string")
    || !Number.isSafeInteger(row.record_version) || Number(row.record_version) < 1
    || typeof row.can_edit !== "boolean" || typeof row.can_delete !== "boolean" || typeof row.can_pin !== "boolean") {
    throw new TypeError("Invalid school note.");
  }
  return {
    id: row.id, body: row.body, pinned: row.pinned, authorDisplayName: row.author_display_name,
    createdAt: row.created_at, editedAt: row.edited_at as string | null, recordVersion: Number(row.record_version),
    canEdit: row.can_edit, canDelete: row.can_delete, canPin: row.can_pin,
  };
}
export function decodeView(value: unknown): SchoolNotesView {
  const row = record(value);
  if (!Array.isArray(row.items) || typeof row.can_create !== "boolean" || !Number.isSafeInteger(row.pinned_limit)) {
    throw new TypeError("Invalid school notes response.");
  }
  return { items: row.items.map(decodeNote), canCreate: row.can_create, pinnedLimit: Number(row.pinned_limit) };
}

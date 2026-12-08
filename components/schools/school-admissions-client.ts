import { requestApi } from "../../lib/api/client.ts";

/**
 * Browser client for crawler-sourced admission records on a school
 * (GET /api/v1/school-directory/{schoolId}/admissions, BR-051 v76). Read-only:
 * values are what the crawler found on the school's site, shown as found.
 */
export const ADMISSION_TYPES = ["s1_admission", "transfer", "general_admission", "special_school", "unknown"] as const;
export type AdmissionType = typeof ADMISSION_TYPES[number];
export const ADMISSION_CONFIDENCE = ["high", "medium", "low"] as const;
export type AdmissionConfidence = typeof ADMISSION_CONFIDENCE[number];

/** Text fields in display order; each holds the crawler's text or null when not found. */
export const ADMISSION_DATE_FIELDS = [
  "application_open", "submission_deadline", "application_period", "exam_date",
  "interview_date", "second_interview_date", "result_notification_date", "published_date",
] as const;
export const ADMISSION_TEXT_FIELDS = ["application_method", "required_materials"] as const;
type AdmissionTextKey = typeof ADMISSION_DATE_FIELDS[number] | typeof ADMISSION_TEXT_FIELDS[number];

export interface AdmissionLink { readonly label: string; readonly url: string }
export type SchoolAdmission = {
  readonly id: string;
  readonly admissionType: AdmissionType;
  readonly sourceUrl: string | null;
  readonly formLinks: readonly AdmissionLink[];
  readonly confidence: AdmissionConfidence | null;
  readonly needsReview: boolean;
  readonly checkedAt: string;
} & { readonly [K in AdmissionTextKey]: string | null };

export function listSchoolAdmissions(schoolId: string, signal?: AbortSignal) {
  return requestApi({ path: `/api/v1/school-directory/${encodeURIComponent(schoolId)}/admissions`, signal }, decodeAdmissions);
}

export function decodeAdmissions(value: unknown): readonly SchoolAdmission[] {
  const root = record(value);
  if (!Array.isArray(root.admissions)) throw new TypeError("Invalid admissions response.");
  return Object.freeze(root.admissions.map(decodeAdmission));
}

function decodeAdmission(value: unknown): SchoolAdmission {
  const row = record(value);
  if (typeof row.id !== "string" || !row.id) throw invalid();
  if (!(ADMISSION_TYPES as readonly unknown[]).includes(row.admission_type)) throw invalid();
  if (row.confidence !== null && !(ADMISSION_CONFIDENCE as readonly unknown[]).includes(row.confidence)) throw invalid();
  if (row.review_status !== "auto_selected" && row.review_status !== "needs_review") throw invalid();
  if (typeof row.checked_at !== "string" || Number.isNaN(Date.parse(row.checked_at))) throw invalid();
  if (!Array.isArray(row.form_links)) throw invalid();
  const texts = Object.fromEntries([...ADMISSION_DATE_FIELDS, ...ADMISSION_TEXT_FIELDS].map(key => [key, optionalText(row[key])]));
  return Object.freeze({
    id: row.id,
    admissionType: row.admission_type as AdmissionType,
    sourceUrl: httpUrl(row.source_url),
    formLinks: Object.freeze(row.form_links.flatMap((link) => {
      const item = record(link);
      const url = httpUrl(item.url);
      return url ? [Object.freeze({ label: optionalText(item.label) ?? url, url })] : [];
    })),
    confidence: row.confidence as AdmissionConfidence | null,
    needsReview: row.review_status === "needs_review",
    checkedAt: row.checked_at,
    ...texts,
  } as SchoolAdmission);
}

function optionalText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw invalid();
  return value.trim() || null;
}
/** Only http(s) links are rendered; anything else is dropped rather than linked. */
function httpUrl(value: unknown): string | null {
  const text = optionalText(value);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}
function invalid() {
  return new TypeError("Invalid admissions response.");
}

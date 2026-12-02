import type { MutationEffectBundle } from "../../audit/public.ts";
import {
  type SchoolBaseRecord,
  type SchoolOverlayRevision,
  type SchoolResolutionProvenance,
} from "../domain/contract.ts";
import { resolveSchoolView, type ResolvedSchoolView } from "../domain/resolver.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface SchoolResolutionClock {
  nowMs(): number;
}

export interface SchoolResolutionSource {
  readonly base: SchoolBaseRecord;
  readonly revisions: readonly SchoolOverlayRevision[];
  readonly resolvedRevisionId?: string | null;
}

/** Immutable facts that a SchoolTarget stores instead of a mutable pointer. */
export interface ResolvedSchoolPin {
  readonly resolvedRevisionId: string | null;
  readonly baseSnapshotId: string;
  readonly overlayRevisionId: string | null;
  readonly resolutionSha256: string;
  readonly provenance: Readonly<Record<string, SchoolResolutionProvenance>>;
}

export interface ResolvedSchoolTargetView {
  readonly view: ResolvedSchoolView;
  readonly pin: ResolvedSchoolPin;
}

export interface DisableSchoolOverlayCommand {
  readonly expectedRecordVersion: number;
  readonly reason: string;
  readonly requestId: string;
  readonly idempotencyKey: string;
}

export interface DisableSchoolOverlayResult {
  readonly overlayRevisionId: string;
  readonly recordVersion: number;
  readonly rollback: ResolvedSchoolTargetView;
}

export interface ResolvedSchoolViewRepository {
  /** Authorizes the school read and returns immutable snapshot/revision facts. */
  readResolvedSchool(input: {
    readonly organizationId: string;
    readonly actorUserId: string;
    readonly schoolId: string;
  }): Promise<SchoolResolutionSource>;

  /**
   * Production implementations must authorize the reviewer, lock the overlay
   * receipt and current resolver inputs, enforce the version/idempotency
   * checks, append the disabled receipt and rollback resolved revision, then
   * atomically append audit/outbox facts.
   */
  disableApprovedOverlay(input: {
    readonly organizationId: string;
    readonly actorUserId: string;
    readonly actorRole: "founder" | "data_reviewer";
    readonly schoolId: string;
    readonly overlayRevisionId: string;
    readonly rollbackResolvedRevisionId: string;
    readonly expectedRecordVersion: number;
    readonly reason: string;
    readonly requestId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly disabledAtMs: number;
    readonly effects: MutationEffectBundle;
  }): Promise<DisableSchoolOverlayResult>;
}

export type SchoolResolutionErrorCode =
  | "SCHOOL_RESOLUTION_INVALID"
  | "SCHOOL_RESOLUTION_NOT_FOUND"
  | "SCHOOL_RESOLUTION_FORBIDDEN"
  | "SCHOOL_OVERLAY_REVIEWER_REQUIRED"
  | "SCHOOL_OVERLAY_NOT_APPROVED"
  | "SCHOOL_OVERLAY_SELF_REVIEW_DENIED"
  | "SCHOOL_OVERLAY_STALE_VERSION"
  | "SCHOOL_OVERLAY_IDEMPOTENCY_KEY_REUSED"
  | "SCHOOL_OVERLAY_IDEMPOTENCY_IN_PROGRESS";

export class SchoolResolutionError extends Error {
  readonly code: SchoolResolutionErrorCode;

  constructor(code: SchoolResolutionErrorCode) {
    super(`School resolution rejected ${code}.`);
    this.name = "SchoolResolutionError";
    this.code = code;
  }
}

export function resolveSchoolTargetView(source: SchoolResolutionSource): ResolvedSchoolTargetView {
  let view: ResolvedSchoolView;
  try {
    view = resolveSchoolView(source.base, source.revisions);
  } catch {
    throw new SchoolResolutionError("SCHOOL_RESOLUTION_INVALID");
  }

  if (view.overlayRevisionId !== null) {
    const selected = source.revisions.find(
      (revision) => revision.revisionId === view.overlayRevisionId,
    );
    if (!selected || selected.status !== "approved") {
      throw new SchoolResolutionError("SCHOOL_OVERLAY_NOT_APPROVED");
    }
  }

  const provenance = Object.freeze(
    Object.fromEntries(
      Object.entries(view.provenance).map(([fieldName, fieldProvenance]) => [
        fieldName,
        Object.freeze({ ...fieldProvenance }),
      ]),
    ),
  ) as Readonly<Record<string, SchoolResolutionProvenance>>;
  return Object.freeze({
    view,
    pin: Object.freeze({
      resolvedRevisionId: source.resolvedRevisionId ?? null,
      baseSnapshotId: view.baseSnapshotId,
      overlayRevisionId: view.overlayRevisionId,
      resolutionSha256: view.resolutionSha256,
      provenance,
    }),
  });
}

export function persistResolvedSchoolPin(
  resolved: ResolvedSchoolTargetView,
  resolvedRevisionId: string,
): ResolvedSchoolTargetView {
  assertUuid(resolvedRevisionId);
  return Object.freeze({
    view: resolved.view,
    pin: Object.freeze({ ...resolved.pin, resolvedRevisionId }),
  });
}

function assertUuid(value: string): void {
  if (!UUID.test(value)) throw new SchoolResolutionError("SCHOOL_RESOLUTION_INVALID");
}

import assert from "node:assert/strict";
import test from "node:test";
import { DuplicateReviewError, DuplicateReviewService, type DuplicateReviewRepository } from "../../../modules/crm/application/duplicate-review-service.ts";
import type { IdentitySessionActor } from "../../../modules/identity/public.ts";

// BR-020/BR-021 exclude manual merges from Release 1. Keep the historical
// service fail-closed rather than restoring capabilities removed by fe961a4.
for (const operation of ["search", "create", "list", "compare", "merge", "correct"] as const) {
  test(`retired duplicate ${operation} denies every historical role before persistence`, async () => {
    let calls = 0;
    const unexpected = async (): Promise<never> => { calls++; throw new Error("repository reached"); };
    const repository: DuplicateReviewRepository = {
      searchRecords: unexpected, listCandidates: unexpected, findCandidate: unexpected,
      createCandidate: unexpected, mergeCandidate: unexpected, correctMerge: unexpected,
    };
    const service = new DuplicateReviewService(repository);
    for (const role of ["founder", "advisor", "data_reviewer", "admin", "contractor"] as const) {
      const actor: IdentitySessionActor = { userId: "51000000-0000-4000-8000-000000000101",
        organizationId: "51000000-0000-4000-8000-000000000001", role,
        sessionId: "51000000-0000-4000-8000-000000000901", capturedSessionVersion: 1, reauthenticatedAtMs: null };
      const id = "71000000-0000-4000-8000-000000000001";
      const run = () => {
        switch (operation) {
          case "search": return service.searchRecords(actor, "student", "Synthetic");
          case "list": return service.listCandidates(actor, "student", "review_required");
          case "compare": return service.findCandidate(actor, id);
          // Valid historical commands must still be rejected before persistence.
          case "create": return service.createCandidate({ actor, command: { entityType: "student", leftRecordId: id, rightRecordId: "71000000-0000-4000-8000-000000000002", requestId: "test", idempotencyKey: "test-create" } });
          case "merge": return service.mergeCandidate({ actor, command: { candidateId: id, sourceRecordId: id, canonicalRecordId: "71000000-0000-4000-8000-000000000002", expectedCandidateRecordVersion: 1, expectedSourceRecordVersion: 1, expectedCanonicalRecordVersion: 1, fieldSelections: ["display_name", "date_of_birth", "contact_email", "contact_phone"].map(fieldName => ({ fieldName, sourceRecordId: id })), reasonCode: "duplicate.confirmed", requestId: "test", idempotencyKey: "test-merge" } });
          case "correct": return service.correctMerge({ actor, command: { mergeId: id, expectedMergeRecordVersion: 1, reasonCode: "duplicate.merge.corrected", requestId: "test", idempotencyKey: "test-correct" } });
        }
      };
      await assert.rejects(async () => run(), (error: unknown) => error instanceof DuplicateReviewError && error.code === "DUPLICATE_REVIEW_FORBIDDEN");
    }
    assert.equal(calls, 0);
  });
}

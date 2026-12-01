import assert from "node:assert/strict";
import test from "node:test";

import {
  CaseWorkspaceError,
  CaseWorkspaceService,
  isCaseWorkspaceError,
  type CaseWorkspaceRepository,
} from "../../modules/cases/application/workspace-service.ts";
import type { IdentitySessionActor } from "../../modules/identity/public.ts";

const ids = Object.freeze({
  organization: "41000000-0000-4000-8000-000000000001",
  actor: "41000000-0000-4000-8000-000000000002",
  session: "41000000-0000-4000-8000-000000000003",
  student: "41000000-0000-4000-8000-000000000004",
  binding: "41000000-0000-4000-8000-000000000005",
  manifest: "41000000-0000-4000-8000-000000000006",
  case: "41000000-0000-4000-8000-000000000007",
  assessment: "41000000-0000-4000-8000-000000000008",
  transition: "41000000-0000-4000-8000-000000000009",
  audit: "41000000-0000-4000-8000-00000000000a",
  assignment: "41000000-0000-4000-8000-00000000000c",
  outbox: "41000000-0000-4000-8000-00000000000b",
});

test("creates an existing-student case with audit and idempotency context", async () => {
  let observed: Parameters<CaseWorkspaceRepository["createCase"]>[0] | undefined;
  const repository = fakeRepository({
    async createCase(input) {
      observed = input;
      return {
        id: input.serviceCaseId,
        recordVersion: 2,
      };
    },
  });
  const createdIds = [ids.case, ids.assessment, ids.assignment, ids.audit, ids.outbox, ids.transition];
  const service = new CaseWorkspaceService(
    repository,
    () => createdIds.shift()!,
    () => Date.parse("2026-08-18T10:00:00.000Z"),
  );

  const result = await service.createCase({ actor: actor("advisor"), command: command() });

  assert.deepEqual(result, { id: ids.case, recordVersion: 2 });
  assert.equal(observed?.actorRole, "advisor");
  assert.equal(observed?.idempotencyKey, "case-workspace-test-1");
  assert.match(observed?.requestHash ?? "", /^[a-f0-9]{64}$/);
  assert.match(observed?.responseHash ?? "", /^[a-f0-9]{64}$/);
  assert.equal(observed?.primaryAdvisorAssignmentId, ids.assignment);
  assert.equal(new Set([ids.case, ids.assessment, ids.assignment, ids.audit, ids.outbox, ids.transition]).size, 6);
  assert.equal(observed?.transitionFactId, ids.transition);
  assert.equal(observed?.effects.audit.id, ids.audit);
  assert.equal(observed?.effects.outbox.auditEventId, ids.audit);
  assert.equal(observed?.effects.audit.resourceId, ids.case);
});

test("rejects non-workspace roles before repository access", async () => {
  let called = false;
  const service = new CaseWorkspaceService(fakeRepository({
    async createCase() {
      called = true;
      throw new Error("unexpected");
    },
  }));

  await assert.rejects(
    service.createCase({ actor: actor("contractor"), command: command() }),
    (error: unknown) => error instanceof CaseWorkspaceError &&
      error.code === "CASE_WORKSPACE_FORBIDDEN",
  );
  assert.equal(called, false);
});

test("maps repository conflicts to the application error contract", async () => {
  const createdIds = [ids.case, ids.assessment, ids.assignment, ids.audit, ids.outbox, ids.transition];
  const service = new CaseWorkspaceService(fakeRepository({
    async createCase() {
      throw Object.assign(new Error("duplicated module instance"), {
        name: "CaseWorkspaceRepositoryError",
        code: "CASE_WORKSPACE_DUPLICATE",
      });
    },
  }), () => createdIds.shift()!, () => Date.parse("2026-08-18T10:00:00.000Z"));

  await assert.rejects(
    service.createCase({ actor: actor("founder"), command: command() }),
    (error: unknown) => isCaseWorkspaceError(error, "CASE_WORKSPACE_DUPLICATE"),
  );
});

function fakeRepository(
  override: Pick<CaseWorkspaceRepository, "createCase">,
): CaseWorkspaceRepository {
  return {
    listCases: async () => [],
    findCase: async () => null,
    listOptions: async () => ({ students: [], primaryBindings: [], manifests: [] }),
    ...override,
  };
}

function actor(role: IdentitySessionActor["role"]) {
  return {
    userId: ids.actor,
    organizationId: ids.organization,
    role,
    roles: [role],
    workspaceCapabilities: role === "contractor" ? ["tasks.read"] as const : ["cases.create"] as const,
    sessionId: ids.session,
    capturedSessionVersion: 1,
    reauthenticatedAtMs: null,
  };
}

function command() {
  return {
    studentId: ids.student,
    intakeYear: 2027,
    admissionType: "transfer",
    primaryRoleBindingId: ids.binding,
    manifestId: ids.manifest,
    requestId: "7case-workspace-request",
    idempotencyKey: "case-workspace-test-1",
  };
}

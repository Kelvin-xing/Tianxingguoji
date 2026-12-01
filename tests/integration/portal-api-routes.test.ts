import assert from "node:assert/strict";
import test from "node:test";

import {
  createPortalGrantCollectionHandlers,
  type PortalGrantRouteDependencies,
} from "../../app/api/v1/cases/[caseId]/portal-grants/handler.ts";
import { createPortalGrantItemHandlers } from "../../app/api/v1/cases/[caseId]/portal-grants/[grantId]/handler.ts";
import { createPortalGrantRotateHandler } from "../../app/api/v1/cases/[caseId]/portal-grants/[grantId]/rotate/handler.ts";
import {
  createPortalViewerCollectionHandlers,
  type PortalViewerRouteDependencies,
} from "../../app/api/v1/cases/[caseId]/portal-viewers/handler.ts";
import {
  PORTAL_SESSION_COOKIE_NAME,
  createPortalSessionHandlers,
} from "../../app/api/v1/portal/sessions/handler.ts";
import { createPortalWorkspaceGetHandler } from "../../app/api/v1/portal/workspace/handler.ts";
import { PortalPolicyError } from "../../modules/external-portal/domain/contract.ts";
import { PortalRepositoryError } from "../../modules/external-portal/application/repository-port.ts";
import { PortalRuntimeUnavailable } from "../../modules/external-portal/infrastructure/runtime.ts";

const CASE_ID = "11111111-1111-4111-8111-111111111111";
const GRANT_ID = "22222222-2222-4222-8222-222222222222";
const VIEWER_ID = "33333333-3333-4333-8333-333333333333";
const RELATIONSHIP_ID = "66666666-6666-4666-8666-666666666666";
const context = { params: Promise.resolve({ caseId: CASE_ID }) };
const itemContext = { params: Promise.resolve({ caseId: CASE_ID, grantId: GRANT_ID }) };

function internalDependencies(overrides: Partial<PortalGrantRouteDependencies> = {}): PortalGrantRouteDependencies {
  return {
    authenticateInternal: async () => ({ actorUserId: "44444444-4444-4444-8444-444444444444" }),
    listGrants: async () => [],
    issueGrant: async (input) => ({
      grantId: GRANT_ID,
      rawSecretOnce: "portal-secret-once",
      fingerprint: "ABC123",
      expiresAt: "2026-08-20T10:00:00.000Z",
      status: "active",
      recordVersion: 1,
    }),
    revokeGrant: async () => ({ grantId: GRANT_ID, status: "revoked", recordVersion: 2 }),
    rotateGrant: async (input) => ({
      grantId: "55555555-5555-4555-8555-555555555555",
      rawSecretOnce: "rotated-secret-once",
      fingerprint: "DEF456",
      expiresAt: "2026-08-20T10:00:00.000Z",
      status: "active",
      recordVersion: 1,
    }),
    ...overrides,
  };
}

test("Primary Advisor selects a Guardian relationship and ensures its opaque Portal viewer", async () => {
  let observed: unknown;
  const dependencies: PortalViewerRouteDependencies = {
    authenticateInternal: async () => ({
      actorUserId: "44444444-4444-4444-8444-444444444444",
      organizationId: "77777777-7777-4777-8777-777777777777",
      workspaceCapabilities: ["cases.workflow.manage"],
      roles: ["advisor"],
    }),
    ensureViewer: async (input) => {
      observed = input;
      return {
        viewerId: VIEWER_ID,
        guardianRelationshipId: RELATIONSHIP_ID,
        status: "active",
        recordVersion: 1,
      };
    },
  };
  const handlers = createPortalViewerCollectionHandlers(dependencies);
  const response = await handlers.POST(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-viewers`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "viewer-1", origin: "https://app.test" },
    body: JSON.stringify({ guardian_relationship_id: RELATIONSHIP_ID }),
  }), context);

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    portal_viewer_id: VIEWER_ID,
    guardian_relationship_id: RELATIONSHIP_ID,
    status: "active",
    record_version: 1,
  });
  assert.deepEqual(observed, {
    actorUserId: "44444444-4444-4444-8444-444444444444",
    actor: await dependencies.authenticateInternal(),
    caseId: CASE_ID,
    guardianRelationshipId: RELATIONSHIP_ID,
    idempotencyKey: "viewer-1",
  });
});

test("internal grant routes require idempotency and expected versions and expose raw secrets once", async () => {
  let issueInput: unknown;
  const collection = createPortalGrantCollectionHandlers(internalDependencies({
    issueGrant: async (input) => {
      issueInput = input;
      return internalDependencies().issueGrant(input);
    },
  }));
  const issue = await collection.POST(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-grants`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "issue-1", origin: "https://app.test" },
    body: JSON.stringify({ portal_viewer_id: VIEWER_ID }),
  }), context);
  assert.equal(issue.status, 201);
  assert.equal((await issue.json() as { raw_secret_once: string }).raw_secret_once, "portal-secret-once");
  assert.deepEqual(issueInput, {
    actorUserId: "44444444-4444-4444-8444-444444444444",
    actor: { actorUserId: "44444444-4444-4444-8444-444444444444" },
    caseId: CASE_ID,
    portalViewerId: VIEWER_ID,
    idempotencyKey: "issue-1",
  });

  const missingKey = await collection.POST(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-grants`, {
    method: "POST", headers: { "content-type": "application/json", origin: "https://app.test" }, body: "{}",
  }), context);
  assert.equal(missingKey.status, 400);

  let revokedVersion = 0;
  const item = createPortalGrantItemHandlers(internalDependencies({
    revokeGrant: async (input) => {
      revokedVersion = input.expectedVersion;
      return { grantId: GRANT_ID, status: "revoked", recordVersion: 8 };
    },
  }));
  const revoke = await item.DELETE(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-grants/${GRANT_ID}`, {
    method: "DELETE",
    headers: { "content-type": "application/json", "idempotency-key": "revoke-1", origin: "https://app.test" },
    body: JSON.stringify({ expected_version: 7, reason_code: "manual_revoke" }),
  }), itemContext);
  assert.equal(revoke.status, 200);
  assert.equal(revokedVersion, 7);

  const rotate = createPortalGrantRotateHandler(internalDependencies());
  const rotated = await rotate(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-grants/${GRANT_ID}/rotate`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": "rotate-1", origin: "https://app.test" },
    body: JSON.stringify({ expected_version: 7 }),
  }), itemContext);
  assert.equal(rotated.status, 201);
  assert.equal((await rotated.json() as { raw_secret_once: string }).raw_secret_once, "rotated-secret-once");
});

test("internal routes fail closed with stable authentication, authorization, conflict and runtime responses", async () => {
  const unauthenticated = createPortalGrantCollectionHandlers(internalDependencies({ authenticateInternal: async () => null }));
  assert.equal((await unauthenticated.GET(new Request("https://app.test"), context)).status, 401);

  const forbidden = createPortalGrantCollectionHandlers(internalDependencies({
    listGrants: async () => { throw new PortalPolicyError("PORTAL_SCOPE_DENIED"); },
  }));
  assert.equal((await forbidden.GET(new Request("https://app.test"), context)).status, 403);

  const unavailable = createPortalGrantCollectionHandlers(internalDependencies({
    listGrants: async () => { throw new PortalRuntimeUnavailable(); },
  }));
  const response = await unavailable.GET(new Request("https://app.test"), context);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: { code: "PORTAL_RUNTIME_UNAVAILABLE" } });
});

test("portal redemption uses one generic 401 and sets a separate secure session cookie", async () => {
  for (const code of ["PORTAL_SECRET_INVALID", "PORTAL_GRANT_EXPIRED", "PORTAL_GRANT_REVOKED", "PORTAL_SESSION_LIMIT_REACHED"] as const) {
    const handlers = createPortalSessionHandlers({
      redeem: async () => { throw new PortalPolicyError(code); },
      revokeSession: async () => undefined,
    });
    const response = await handlers.POST(new Request("https://app.test/api/v1/portal/sessions", {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": "redeem-error" }, body: JSON.stringify({ access_key: "x".repeat(96) }),
    }));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: { code: "PORTAL_ACCESS_INVALID" } });
  }

  const handlers = createPortalSessionHandlers({
    redeem: async () => ({ sessionSecret: "opaque-session", absoluteExpiresAt: "2026-08-13T18:00:00.000Z" }),
    revokeSession: async () => undefined,
  });
  const response = await handlers.POST(new Request("https://app.test/api/v1/portal/sessions", {
    method: "POST", headers: { "content-type": "application/json", "idempotency-key": "redeem-valid" }, body: JSON.stringify({ access_key: "x".repeat(96) }),
  }));
  assert.equal(response.status, 201);
  const cookie = response.headers.get("set-cookie") ?? "";
  assert.match(cookie, new RegExp(`^${PORTAL_SESSION_COOKIE_NAME}=opaque-session`));
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Secure/i);
  assert.match(cookie, /SameSite=Strict/i);
  assert.match(cookie, /Path=\//i);
  assert.equal(cookie.includes("tx_session="), false);
});

test("internal grant mutations reject missing and cross-origin requests before authentication", async () => {
  let authenticationAttempts = 0;
  const dependencies = internalDependencies({
    authenticateInternal: async () => {
      authenticationAttempts += 1;
      return { actorUserId: "44444444-4444-4444-8444-444444444444" };
    },
  });
  const collection = createPortalGrantCollectionHandlers(dependencies);
  const item = createPortalGrantItemHandlers(dependencies);
  const rotate = createPortalGrantRotateHandler(dependencies);

  const requests = [
    collection.POST(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-grants`, {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": "missing-origin" },
      body: JSON.stringify({ portal_viewer_id: VIEWER_ID }),
    }), context),
    item.DELETE(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-grants/${GRANT_ID}`, {
      method: "DELETE", headers: { "content-type": "application/json", "idempotency-key": "wrong-origin", origin: "https://evil.test" },
      body: JSON.stringify({ expected_version: 1, reason_code: "manual_revoke" }),
    }), itemContext),
    rotate(new Request(`https://app.test/api/v1/cases/${CASE_ID}/portal-grants/${GRANT_ID}/rotate`, {
      method: "POST", headers: { "content-type": "application/json", "idempotency-key": "wrong-origin", origin: "https://evil.test" },
      body: JSON.stringify({ expected_version: 1 }),
    }), itemContext),
  ];

  for (const response of await Promise.all(requests)) {
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: { code: "PORTAL_ACCESS_DENIED" } });
  }
  assert.equal(authenticationAttempts, 0);
});

test("logout clears the portal cookie when server-side revocation is unavailable", async () => {
  const handlers = createPortalSessionHandlers({
    redeem: async () => { throw new Error("not used"); },
    revokeSession: async () => { throw new PortalRuntimeUnavailable(); },
  });
  const response = await handlers.DELETE(new Request("https://app.test/api/v1/portal/sessions", {
    method: "DELETE",
    headers: { cookie: `${PORTAL_SESSION_COOKIE_NAME}=opaque-session` },
  }));

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: { code: "PORTAL_RUNTIME_UNAVAILABLE" } });
  assert.match(response.headers.get("set-cookie") ?? "", new RegExp(`^${PORTAL_SESSION_COOKIE_NAME}=;`));
  assert.match(response.headers.get("set-cookie") ?? "", /Max-Age=0/i);
});

test("workspace is no-store, reconstructs the allowlist, and rejects missing sessions generically", async () => {
  const handler = createPortalWorkspaceGetHandler({
    getSessionSecret: async () => "opaque-session",
    readWorkspace: async () => ({
      capabilitySetVersion: "portal_case_read_v1",
      customerFacingStage: "Documents in review",
      lastCustomerVisibleUpdateAt: "2026-08-13T10:00:00.000Z",
      schoolTargets: [{ name: "School A", status: "submitted" }],
      actionItems: [{ title: "Upload consent", deadline: null, completed: false }],
      messages: [{ body: "Review started", publishedAt: "2026-08-13T09:00:00.000Z" }],
      internalNotes: "must-not-leak",
      documents: ["must-not-leak"],
    }),
  });
  const response = await handler(new Request("https://app.test/api/v1/portal/workspace"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store, max-age=0");
  const serialized = JSON.stringify(await response.json());
  assert.equal(serialized.includes("must-not-leak"), false);
  assert.equal(serialized.includes("documents"), false);

  const missing = createPortalWorkspaceGetHandler({ getSessionSecret: async () => null, readWorkspace: async () => { throw new Error(); } });
  const denied = await missing(new Request("https://app.test/api/v1/portal/workspace"));
  assert.equal(denied.status, 401);
  assert.deepEqual(await denied.json(), { error: { code: "PORTAL_ACCESS_INVALID" } });
});


test("internal context mismatches return the same refusal without case or guardian existence details", async () => {
  const contextMismatch = async (): Promise<never> => { throw new PortalRepositoryError("PORTAL_CONTEXT_MISMATCH"); };
  const handlers = createPortalGrantCollectionHandlers(internalDependencies({ listGrants: contextMismatch, issueGrant: contextMismatch }));
  const get = await handlers.GET(new Request("https://app.test"), context);
  assert.equal(get.status, 403);
  assert.deepEqual(await get.json(), { error: { code: "PORTAL_ACCESS_DENIED" } });
  const post = await handlers.POST(new Request("https://app.test", {
    method: "POST", headers: { "content-type": "application/json", "idempotency-key": "context-mismatch", "origin": "https://app.test" },
    body: JSON.stringify({ portal_viewer_id: VIEWER_ID }),
  }), context);
  assert.equal(post.status, 403);
  assert.deepEqual(await post.json(), { error: { code: "PORTAL_ACCESS_DENIED" } });
});

test("external context mismatch keeps the generic invalid-access response", async () => {
  const handlers = createPortalSessionHandlers({
    redeem: async () => { throw new PortalRepositoryError("PORTAL_CONTEXT_MISMATCH"); },
    revokeSession: async () => undefined,
  });
  const response = await handlers.POST(new Request("https://app.test/api/v1/portal/sessions", {
    method: "POST", headers: { "content-type": "application/json", "idempotency-key": "external-mismatch" },
    body: JSON.stringify({ access_key: "x".repeat(96) }),
  }));
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: { code: "PORTAL_ACCESS_INVALID" } });
});


test("internal storage failures remain unavailable rather than access denied", async () => {
  const unavailable = async (): Promise<never> => { throw new PortalRepositoryError("PORTAL_STORAGE_FAILURE"); };
  const handlers = createPortalGrantCollectionHandlers(internalDependencies({ listGrants: unavailable, issueGrant: unavailable }));
  const response = await handlers.GET(new Request("https://app.test"), context);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: { code: "PORTAL_RUNTIME_UNAVAILABLE" } });
  const post = await handlers.POST(new Request("https://app.test", {
    method: "POST", headers: { "content-type": "application/json", "idempotency-key": "storage-failure", origin: "https://app.test" },
    body: JSON.stringify({ portal_viewer_id: VIEWER_ID }),
  }), context);
  assert.equal(post.status, 503);
  assert.deepEqual(await post.json(), { error: { code: "PORTAL_RUNTIME_UNAVAILABLE" } });
});

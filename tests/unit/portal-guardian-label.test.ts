import assert from "node:assert/strict";
import test from "node:test";
import { PostgreSqlPortalRepository } from "../../modules/external-portal/infrastructure/postgresql-repository.ts";
import { createPortalGrantCollectionHandlers, type PortalGrantRouteDependencies } from "../../app/api/v1/cases/[caseId]/portal-grants/handler.ts";
import type { TenantTransactionRunner } from "../../modules/shared/server.ts";
const org = '11111111-1111-4111-8111-111111111111', caseId = '22222222-2222-4222-8222-222222222222', actor = '33333333-3333-4333-8333-333333333333';
test('missing viewer keeps grant available with null label, no guardian lookup', async () => {
    let read = false;
    const runner: TenantTransactionRunner = { async run(_context, work) {
            return work({ async query<Row>(q: {
                    text: string;
                    values?: readonly unknown[];
                }) {
                    if (q.text.includes('FROM access_trial_members'))
                        return { rows: [] as Row[] };
                    assert.match(q.text, /LEFT JOIN portal_viewers/);
                    assert.match(q.text, /viewer.organization_id=g.organization_id AND viewer.service_case_id=g.service_case_id/);
                    return { rows: [{ id: caseId, lifecycle_id: caseId, organization_id: org, service_case_id: caseId, portal_viewer_id: actor,
                                capability_set_version: 'portal_case_read_v1', status: 'active', issued_by_user_id: actor, issued_at: new Date(0), expires_at: new Date(1000), record_version: 1, secret_fingerprint: 'a'.repeat(64), guardian_relationship_id: null }] as Row[] };
                } });
        } };
    const repository = new PostgreSqlPortalRepository({ runner, secretPepper: 'x'.repeat(32),
        accessReadPort: { async readActorFacts() { return { organizationStatus: 'active', userStatus: 'active', membershipStatus: 'active', isFounder: false }; } },
        casesReadPort: { async readCaseFacts() { return { studentId: actor, primaryUserId: actor, workflowStatus: 'active', stage: 'signed', updatedAt: new Date(0).toISOString() }; }, async readWorkspaceFacts() { return null; } },
        crmReadPort: { async readGuardianRelationship() { return null; }, async readGuardianLabel() { read = true; throw Error('must not read'); } },
        schoolsReadPort: { async readLabels() { return new Map(); } },
    });
    const result = await repository.listGrants({ organizationId: org, serviceCaseId: caseId, actorUserId: actor });
    assert.equal(result.length, 1);
    assert.equal(result[0]!.displayName, null);
    assert.equal(result[0]!.relationshipType, null);
    assert.equal(result[0]!.relationshipDescription, null);
    assert.equal(read, false);
});
test('internal collection adds only the three named labels and preserves denied response', async () => {
    let denied = false;
    const deps = { authenticateInternal: async () => ({ actorUserId: actor }), listGrants: async () => {
            if (denied) {
                const { PortalRepositoryError } = await import('../../modules/external-portal/application/repository-port.ts');
                throw new PortalRepositoryError('PORTAL_CONTEXT_MISMATCH');
            }
            return [{ grantId: caseId, portalViewerId: actor, fingerprint: 'a'.repeat(64), status: 'active', recordVersion: 1, expiresAt: '2026-12-09T00:00:00.000Z', displayName: '合成家長甲', relationshipType: 'other', relationshipDescription: '合成親屬' }];
        } } as unknown as PortalGrantRouteDependencies;
    const handlers = createPortalGrantCollectionHandlers(deps), request = new Request('http://localhost/api/v1/cases/' + caseId + '/portal-grants'), context = { params: Promise.resolve({ caseId }) };
    const response = await handlers.GET(request, context);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(Object.keys(body.grants[0]).sort(), ['display_name', 'expires_at', 'fingerprint', 'grant_id', 'portal_viewer_id', 'record_version', 'relationship_description', 'relationship_type', 'status']);
    assert.equal(body.grants[0].display_name, '合成家長甲');
    denied = true;
    const refusal = await handlers.GET(request, context);
    assert.equal(refusal.status, 403);
    assert.deepEqual(await refusal.json(), { error: { code: 'PORTAL_ACCESS_DENIED' } });
});

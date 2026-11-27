import assert from 'node:assert/strict';
import test from 'node:test';
import { PostgresqlCaseDashboardProjectionRepository } from '../../modules/operations/infrastructure/postgresql-case-dashboard-repository.ts';
import { caseReadScope } from '../../modules/cases/server.ts';
import { CaseDashboardProjectionService, buildCaseDashboardProjection } from '../../modules/operations/domain/case-dashboard-projection.ts';
import type { TrialPrincipal } from '../../modules/access/public.ts';
import type { TenantTransactionRunner } from '../../modules/shared/server.ts';
const organizationId = '11111111-1111-4111-8111-111111111111';
const userId = '22222222-2222-4222-8222-222222222222';
const nowMs = 1_800_000_000_000;
function principal(level: TrialPrincipal['level']): TrialPrincipal {
  return { userId, organizationId, level, categories: ['international_school'], active: true, recordVersion: 1 };
}
test('shared case scope retains category restrictions and historical advisor scope', () => {
  assert.deepEqual(caseReadScope({ actorRole: 'l2', actorUserId: userId }, principal('l2')).values, [['international_school']]);
  assert.deepEqual(caseReadScope({ actorRole: 'l1', actorUserId: userId }, principal('l1')).values, [['international_school', 'local_school']]);
  assert.deepEqual(caseReadScope({ actorRole: 'advisor', actorUserId: userId }, null), { condition: 'service_case.primary_user_id = $1', values: [userId] });
});
test('L3 repository does not issue any case query or materialize case metadata', async () => {
  const queries: string[] = [];
  const runner = { run: async (_context: unknown, operation: (tx: unknown) => Promise<unknown>) => operation({
    query: async ({ text }: { text: string }) => {
      queries.push(text);
      assert.match(text, /FROM access_trial_members/);
      return { rows: [{ user_id: userId, organization_id: organizationId, level: 'l3', categories: [], active: true, record_version: 1 }] };
    },
  }) } as TenantTransactionRunner;
  const result = await new PostgresqlCaseDashboardProjectionRepository(runner).readDashboardTransaction({
    organizationId, actorUserId: userId, actorRole: 'l3', trialPrincipal: principal('l3'), nowMs,
  });
  assert.equal(queries.length, 1);
  assert.deepEqual(result.projection.cases, []);
  assert.deepEqual(result.authority, { kind: 'advisor', assignedCaseIds: [] });
});
test('historical L1/L2/L3 do not gain access without explicit trial membership', async () => {
  const service = new CaseDashboardProjectionService({ repository: { readDashboardTransaction: async () => { throw new Error('must not read'); } } });
  for (const role of ['l1', 'l2', 'l3', 'admin', 'contractor'] as const) {
    await assert.rejects(service.getDashboard({ actor: { userId, organizationId, role } }), { code: 'CASE_DASHBOARD_FORBIDDEN' });
  }
});
test('disabled or mismatched trial identity fails before reading summaries', async () => {
  const service = new CaseDashboardProjectionService({ repository: { readDashboardTransaction: async () => { throw new Error('must not read'); } } });
  for (const trial of [{ ...principal('l1'), active: false }, { ...principal('l1'), userId: organizationId }, principal('l2')]) {
    await assert.rejects(service.getDashboard({ actor: { userId, organizationId, role: 'l1', trialPrincipal: trial } }), { code: 'CASE_DASHBOARD_FORBIDDEN' });
  }
});
test('explicit L1 gets the projection while the existing authority remains decisive', async () => {
  const projection = buildCaseDashboardProjection({ schemaVersion: 'case_dashboard_source_v1', sourceSnapshotId: 'synthetic', sourceCapturedAtMs: nowMs, organizationId, cases: [] });
  const service = new CaseDashboardProjectionService({ repository: { readDashboardTransaction: async () => ({ projection, authority: { kind: 'founder' } }) } });
  assert.deepEqual((await service.getDashboard({ actor: { userId, organizationId, role: 'l1', trialPrincipal: principal('l1') } })).cases, []);
});


test('Today entry is added only for active trial L3 without adding case capabilities', async () => {
  const { trialWorkspaceCapabilities, workspaceCapabilitiesForRole } = await import('../../modules/access/public.ts');
  const caps = trialWorkspaceCapabilities(principal('l3'));
  assert.ok(caps.includes('today.read'));
  assert.equal(caps.includes('cases.read'), false);
  assert.deepEqual(caps.filter(c => c !== 'today.read' && c !== 'school_directory.manage'), workspaceCapabilitiesForRole('l3'));
  assert.equal(workspaceCapabilitiesForRole('l3').includes('today.read'), false);
  assert.equal(workspaceCapabilitiesForRole('contractor').includes('today.read'), false);
  assert.deepEqual(trialWorkspaceCapabilities({ ...principal('l3'), active: false }), []);
});

for (const level of ['l1', 'l2'] as const) {
  test(`${level} live capture time is independent of historical case edits`, async () => {
    const queries: string[] = [];
    const captured = nowMs + 100;
    const runner = { run: async (_context: unknown, operation: (tx: unknown) => Promise<unknown>) => operation({
      query: async ({ text }: { text: string }) => {
        queries.push(text);
        if (text.includes('FROM access_trial_members')) return { rows: [{ user_id: userId, organization_id: organizationId, level, categories: ['international_school'], active: true, record_version: 1 }] };
        if (text.includes('SELECT role_binding.id')) return { rows: [{ id: userId }], rowCount: 1 };
        if (text.includes('SELECT binding.role')) return { rows: [{ role: level }] };
        if (text.includes('AS captured_at_ms')) {
          assert.match(text, /transaction_timestamp\(\)/);
          assert.doesNotMatch(text, /updated_at|cases_service_cases/);
          return { rows: [{ captured_at_ms: captured }] };
        }
        if (text.includes('SELECT service_case.id AS case_id')) return { rows: [] };
        throw new Error('Unexpected query');
      },
    }) } as unknown as TenantTransactionRunner;
    const result = await new PostgresqlCaseDashboardProjectionRepository(runner).readDashboardTransaction({ organizationId, actorUserId: userId, actorRole: level, trialPrincipal: principal(level), nowMs });
    assert.equal(result.projection.sourceCapturedAtMs, captured);
    assert.ok(queries.some(query => query.includes('business_category = ANY')));
  });
}

import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { Client, type ClientConfig } from "pg";
import { PortalService } from "../../modules/external-portal/application/service.ts";
import { PostgreSqlPortalRepository } from "../../modules/external-portal/infrastructure/postgresql-repository.ts";
import { PostgreSqlAccessPortalReadAdapter } from "../../modules/access/server.ts";
import { PostgreSqlCasesPortalReadAdapter } from "../../modules/cases/server.ts";
import { PostgreSqlCrmPortalReadAdapter } from "../../modules/crm/server.ts";
import { PostgreSqlSchoolsPortalReadAdapter } from "../../modules/schools/server.ts";
import type { TenantTransactionRunner } from "../../modules/shared/server.ts";
import { NEON_TEST_ORGANIZATION, NEON_TEST_PRINCIPALS, NEON_TEST_STUDENTS } from "../../scripts/db/neon-test-synthetic-fixture.ts";
/** Current baseline, real FKs/RLS, all fixture changes rolled back. */
export async function assertPortalGuardianLabels(config: ClientConfig): Promise<void> {
    const client = new Client(config);
    const org = NEON_TEST_ORGANIZATION.id;
    const advisor = NEON_TEST_PRINCIPALS.find((p) => p.role === "advisor")!;
    const other = NEON_TEST_PRINCIPALS.find((p) => p.role === "admin")!;
    const [student, second] = NEON_TEST_STUDENTS;
    const caseId = randomUUID(), secondCase = randomUUID(), secondRelation = randomUUID();
    const setContext = async (organizationId: string, userId: string) => {
        await client.query("SELECT set_config('app.organization_id',$1,true),set_config('app.actor_user_id',$2,true)", [organizationId, userId]);
    };
    const runner: TenantTransactionRunner = { async run(context, work) {
            await setContext(context.organizationId, context.actorUserId!);
            return work({ async query<Row>(query: {
                    text: string;
                    values?: readonly unknown[];
                }) {
                    const result = await client.query(query.text, query.values ? [...query.values] : undefined);
                    return { rows: result.rows as Row[], rowCount: result.rowCount };
                } });
        } };
    let labelReads = 0;
    const crm = new PostgreSqlCrmPortalReadAdapter();
    const repository = new PostgreSqlPortalRepository({ runner, secretPepper: "synthetic-only-label-test-pepper-32-chars",
        accessReadPort: new PostgreSqlAccessPortalReadAdapter(), casesReadPort: new PostgreSqlCasesPortalReadAdapter(),
        schoolsReadPort: new PostgreSqlSchoolsPortalReadAdapter(), crmReadPort: {
            readGuardianRelationship: crm.readGuardianRelationship.bind(crm),
            async readGuardianLabel(tx, input) { labelReads++; return crm.readGuardianLabel(tx, input); },
        },
    });
    try {
        await client.connect();
        await client.query("BEGIN");
        await setContext(org, advisor.userId);
        for (const id of [caseId, secondCase]) {
            await client.query(`INSERT INTO cases_service_cases
        (id,organization_id,student_id,case_number,application_type,intake_year,admission_type,
         primary_role_binding_id,primary_membership_id,primary_user_id,primary_role,stage,
         workflow_status,record_version,current_primary_advisor_assignment_id,business_category)
        VALUES ($1,$2,$3,$4,'k12',2090,'transfer',$5,$6,$7,'advisor','signed','active',1,gen_random_uuid(),'international_school')`, [id, org, id === caseId ? student!.id : second!.id, `LABEL-${id}`, advisor.roleBindingId, advisor.membershipId, advisor.userId]);
            await client.query(`INSERT INTO cases_primary_advisor_assignments
        (id,organization_id,service_case_id,advisor_role_binding_id,membership_id,advisor_user_id,advisor_role,starts_at,assignment_reason)
        SELECT current_primary_advisor_assignment_id,organization_id,id,primary_role_binding_id,primary_membership_id,primary_user_id,'advisor',created_at,'label_fixture'
        FROM cases_service_cases WHERE id=$1`, [id]);
        }
        await client.query(`INSERT INTO crm_student_guardian_relationships
      (id,organization_id,student_id,guardian_id,relationship_type,relationship_description,is_legal_guardian,is_primary_contact,is_emergency_contact,is_billing_contact,notification_consent,starts_at)
      VALUES ($1,$2,$3,$4,'other','合成親屬',true,false,false,false,false,transaction_timestamp())`, [secondRelation, org, student!.id, second!.guardianId]);
        const expected = new Map<string, string>();
        for (const [id, relationship, name] of [[caseId, student!.relationshipId, student!.guardianName], [caseId, secondRelation, second!.guardianName], [secondCase, second!.relationshipId, second!.guardianName]]) {
            const viewer = randomUUID(), grant = randomUUID();
            await client.query(`INSERT INTO portal_viewers (id,organization_id,service_case_id,subject_type,guardian_relationship_id,status)
        VALUES ($1,$2,$3,'guardian',$4,'active')`, [viewer, org, id, relationship]);
            await client.query(`INSERT INTO portal_access_grants
        (id,lifecycle_id,organization_id,service_case_id,portal_viewer_id,keyed_secret_hash,secret_fingerprint,capability_set_version,status,issued_by_user_id,issued_at,expires_at)
        VALUES ($1,$1,$2,$3,$4,decode($5,'hex'),$5,'portal_case_read_v1','active',$6,transaction_timestamp(),transaction_timestamp()+interval '7 days')`, [grant, org, id, viewer, grant.replaceAll('-', '').repeat(2), advisor.userId]);
            if (id === caseId)
                expected.set(grant, name);
        }
        const input = { organizationId: org, serviceCaseId: caseId, actorUserId: advisor.userId };
        const grants = await repository.listGrants(input);
        assert.equal(grants.length, 2);
        for (const grant of grants)
            assert.equal(grant.displayName, expected.get(grant.id));
        assert.equal(grants.find((g) => g.displayName === second!.guardianName)?.relationshipDescription, '合成親屬');
        assert.equal((await repository.listGrants({ ...input, serviceCaseId: secondCase })).length, 1);
        const sessionId = randomUUID();
        const secret = 's'.repeat(43);
        const grantId = grants[0]!.id;
        const digest = createHmac('sha256', 'synthetic-only-label-test-pepper-32-chars')
            .update(`session:${grantId}:${secret}`).digest();
        const seededSession = await client.query<{ first_read_ms: string }>(`INSERT INTO portal_sessions
          (id,organization_id,service_case_id,grant_id,session_slot,keyed_session_hash,status,
           grant_expires_at,last_seen_at,idle_expires_at,absolute_expires_at)
          SELECT $1,organization_id,service_case_id,id,1,$2,'active',expires_at,
            transaction_timestamp(),transaction_timestamp()+interval '15 minutes',
            transaction_timestamp()+interval '8 hours' FROM portal_access_grants WHERE id=$3
          RETURNING ceil(extract(epoch FROM created_at) * 1000)::bigint AS first_read_ms`,
            [sessionId, digest, grantId]);
        const read = { sessionSecret: `p1.${org}.${caseId}.${sessionId}.${secret}`,
            requestId: 'synthetic-portal-refresh', nowMs: Number(seededSession.rows[0].first_read_ms) };
        const first = await repository.readSession(read);
        const refreshed = await repository.readSession({ ...read, nowMs: read.nowMs + 1 });
        assert.equal(first.session.lastSeenAtMs, read.nowMs);
        assert.equal(refreshed.session.lastSeenAtMs, read.nowMs + 1);
        assert.deepEqual(refreshed.workspace, first.workspace);
        const events = await client.query(`SELECT count(DISTINCT audit_event_id)::int AS audits,
          count(DISTINCT idempotency_key)::int AS deliveries FROM audit_outbox
          WHERE aggregate_id=$1 AND event_type='portal.session.read'`, [sessionId]);
        assert.deepEqual(events.rows[0], { audits: 2, deliveries: 2 });
        const service = new PortalService({ repository, secretPepper: "synthetic-only-label-test-pepper-32-chars",
            clock: { nowMs: () => read.nowMs + 30_000 } });
        const replacement = await service.reissueGrant({
            actor: { actorUserId: advisor.userId, organizationId: org, roles: ['advisor'], workspaceCapabilities: ['cases.workflow.manage'] },
            serviceCaseId: caseId, portalViewerId: grants[0]!.portalViewerId, grantId,
            expectedRecordVersion: grants[0]!.recordVersion, idempotencyKey: 'clock-skew-rotate', requestId: 'clock-skew-rotate',
        });
        assert.equal(replacement.status, 'active');
        assert.notEqual(replacement.grantId, grantId);
        await assert.rejects(repository.readSession(read), { code: 'PORTAL_SECRET_INVALID' });
        await setContext(org, advisor.userId);
        await client.query("SAVEPOINT missing_viewer");
        await assert.rejects(client.query(`INSERT INTO portal_access_grants
      (id,lifecycle_id,organization_id,service_case_id,portal_viewer_id,keyed_secret_hash,secret_fingerprint,capability_set_version,status,issued_by_user_id,issued_at,expires_at)
      VALUES ($1,$1,$2,$3,$4,decode($5,'hex'),$5,'portal_case_read_v1','active',$6,transaction_timestamp(),transaction_timestamp()+interval '7 days')`, [randomUUID(), org, caseId, randomUUID(), 'cd'.repeat(32), advisor.userId]), { code: '23503' });
        await client.query("ROLLBACK TO SAVEPOINT missing_viewer");
        const before = labelReads;
        await assert.rejects(repository.listGrants({ ...input, actorUserId: other.userId }), { code: 'PORTAL_CONTEXT_MISMATCH' });
        assert.equal(labelReads, before, 'denial happens before any guardian label read');
        await assert.rejects(repository.listGrants({ ...input, organizationId: randomUUID() }), { code: 'PORTAL_CONTEXT_MISMATCH' });
        assert.equal(labelReads, before);
        await setContext(org, advisor.userId);
        await client.query("UPDATE crm_student_guardian_relationships SET ends_at=starts_at+interval '1 second',record_version=record_version+1,updated_at=starts_at+interval '1 second',ended_by_user_id=$2,end_reason_code='other' WHERE id=$1", [secondRelation, advisor.userId]);
        const ended = await repository.listGrants(input);
        const endedGrant = ended.find((g) => expected.get(g.id) === second!.guardianName)!;
        assert.equal(endedGrant.displayName, null);
        assert.equal(endedGrant.relationshipType, null);
        assert.equal(endedGrant.relationshipDescription, null);
        // Missing/cross-case/cross-org relationships cannot manufacture labels.
        const tx = { async query<Row>(q: {
                text: string;
                values?: readonly unknown[];
            }) { const r = await client.query(q.text, q.values ? [...q.values] : undefined); return { rows: r.rows as Row[], rowCount: r.rowCount }; } };
        assert.equal(await crm.readGuardianLabel(tx, { organizationId: org, relationshipId: randomUUID(), studentId: student!.id }), null);
        assert.equal(await crm.readGuardianLabel(tx, { organizationId: org, relationshipId: student!.relationshipId, studentId: second!.id }), null);
        assert.equal(await crm.readGuardianLabel(tx, { organizationId: randomUUID(), relationshipId: student!.relationshipId, studentId: student!.id }), null);
    }
    finally {
        await client.query("ROLLBACK").catch(() => { });
        await client.end();
    }
}

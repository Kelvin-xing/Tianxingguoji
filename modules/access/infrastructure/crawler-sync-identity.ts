import { randomUUID } from 'node:crypto';
import type { TenantTransaction } from '../../shared/server.ts';

export async function ensureCrawlerMembership(tx: TenantTransaction, actorUserId: string, organizationId: string) {
    await tx.query({text:`INSERT INTO access_organization_memberships(id,organization_id,user_id,status,activated_at)
      VALUES ($1,$2,$3,'active',transaction_timestamp()) ON CONFLICT(organization_id,user_id) DO NOTHING`,values:[randomUUID(),organizationId,actorUserId]});
    await tx.query({text:`INSERT INTO access_employee_profiles(membership_id,organization_id,display_name,employment_type)
      SELECT id,organization_id,'爬蟲同步','FULL_TIME' FROM access_organization_memberships WHERE organization_id=$1 AND user_id=$2
      ON CONFLICT(membership_id) DO NOTHING`,values:[organizationId,actorUserId]});
}

import type { TenantTransaction } from '../../shared/server.ts';

export async function ensureCrawlerIdentity(tx: TenantTransaction, actorUserId: string) {
    // Provision on first use so installing the schema leaves business tables empty.
    await tx.query({text:`INSERT INTO identity_users(id,normalized_email,status,activated_at)
      VALUES ($1,'school-crawler@system.invalid','active',transaction_timestamp()) ON CONFLICT(id) DO NOTHING`,values:[actorUserId]});
}

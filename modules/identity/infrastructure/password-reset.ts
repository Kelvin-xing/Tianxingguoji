import "server-only";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { normalizeInternalEmail, passwordBytes, deriveInternalEmailVerifier } from "../application/internal-email.ts";
import { withAuthTransaction, type DatabaseClient } from "./postgresql-client.ts";
import { establishOrganizationContext } from "./postgresql-internal-email-repository.ts";
import { sendPasswordEmail } from "../../email/server.ts";

const digest = (s: string) => createHash("sha256").update(s).digest();
function rateLimitDigest(value: string) {
  const key = process.env.PASSWORD_RESET_HMAC_KEY;
  if (!key || Buffer.byteLength(key) < 32) throw new Error("RESET_CONFIGURATION_UNAVAILABLE");
  return createHmac("sha256", key).update(value).digest();
}
type Subject = {user_id: string; normalized_email: string};
async function audit(client: DatabaseClient, kind: string) {
  await client.query("INSERT INTO identity_password_reset_events(kind) VALUES ($1)", [kind]);
}

export async function requestPasswordReset(emailInput: string, ip: string, deliver = sendPasswordEmail) {
  const email = normalizeInternalEmail(emailInput);
  const credential = "v1." + randomBytes(32).toString("base64url");
  const subject = await withAuthTransaction(async client => {
    const org = await establishOrganizationContext(client);
    if (!org) throw new Error("RESET_UNAVAILABLE");
    const mailHash = rateLimitDigest("mail:" + (email ?? "invalid"));
    const ipHash = rateLimitDigest("ip:" + ip);
    // Use the same lock order for all requests, including unknown accounts.
    for (const hash of [mailHash, ipHash]) {
      await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [hash.readBigInt64BE().toString()]);
    }
    const window = await client.query<{ limited: boolean }>(`SELECT
      (SELECT count(*) FROM identity_password_reset_events WHERE kind='requested' AND email_digest=$1
        AND occurred_at > clock_timestamp()-interval '1 hour') >= 3 OR
      (SELECT count(*) FROM identity_password_reset_events WHERE kind='requested' AND ip_digest=$2
        AND occurred_at > clock_timestamp()-interval '1 hour') >= 20 AS limited`, [mailHash,ipHash]);
    if (window.rows[0]?.limited) { await audit(client, "limited"); return null; }
    await client.query("INSERT INTO identity_password_reset_events(kind,email_digest,ip_digest) VALUES ('requested',$1,$2)", [mailHash,ipHash]);
    if (!email) return null;
    const found = await client.query<Subject>(`SELECT u.id AS user_id,u.normalized_email
      FROM identity_users u JOIN identity_internal_credentials c ON c.user_id=u.id
      WHERE u.normalized_email=$1 AND u.status='active' AND c.status='active' FOR UPDATE OF c`, [email]);
    const row = found.rows[0];
    if (!row) return null;
    await client.query(`INSERT INTO identity_password_resets(user_id,token_hash,expires_at)
      VALUES ($1,$2,clock_timestamp()+interval '30 minutes') ON CONFLICT(user_id) DO UPDATE
      SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,consumed_at=NULL`, [row.user_id,digest(credential)]);
    return { ...row, org };
  });
  if (subject) await deliver(subject, "password_reset", credential);
}

export type ResetOutcome = "success" | "invalid_link" | "password";
export async function completePasswordReset(token: string, password: string, confirmation: string, deliver = sendPasswordEmail): Promise<ResetOutcome> {
  const secret = passwordBytes(password);
  const hash = digest(token);
  try {
    const result = await withAuthTransaction(async client => {
      const org = await establishOrganizationContext(client);
      if (!org) throw new Error("RESET_UNAVAILABLE");
      const found = await client.query<Subject>(`SELECT u.id AS user_id,u.normalized_email FROM identity_password_resets r
        JOIN identity_users u ON u.id=r.user_id JOIN identity_internal_credentials c ON c.user_id=u.id
        WHERE r.token_hash=$1 AND r.consumed_at IS NULL AND r.expires_at>clock_timestamp()
          AND u.status='active' AND c.status='active' FOR UPDATE OF c,u`, [hash]);
      const row = found.rows[0];
      if (!row || !/^v1\.[A-Za-z0-9_-]{43}$/.test(token)) { await audit(client,"invalid_link"); return "invalid_link"; }
      if (!secret || password !== confirmation) { await audit(client,"password"); return "password"; }
      const consumed = await client.query(`UPDATE identity_password_resets SET consumed_at=clock_timestamp()
        WHERE user_id=$1 AND token_hash=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp() RETURNING user_id`, [row.user_id,hash]);
      if (!consumed.rows.length) { await audit(client,"invalid_link"); return "invalid_link"; }
      await client.query("SELECT set_config('app.actor_user_id',$1,true)",[row.user_id]);
      const salt = randomBytes(32);
      const verifier = await deriveInternalEmailVerifier(secret,salt);
      try {
        await client.query(`UPDATE identity_internal_credentials SET password_salt=$2,password_verifier=$3,
          credential_version=credential_version+1,failed_attempt_count=0,locked_until=NULL,
          failure_window_started_at=NULL,updated_at=clock_timestamp() WHERE user_id=$1`,[row.user_id,salt,verifier]);
      } finally { verifier.fill(0); }
      await client.query(`UPDATE identity_users SET session_version=session_version+1,
        record_version=record_version+1,updated_at=clock_timestamp() WHERE id=$1`,[row.user_id]);
      await client.query(`UPDATE identity_sessions SET status='revoked',revoked_at=clock_timestamp(),
        revoke_reason='password_reset',record_version=record_version+1,updated_at=clock_timestamp()
        WHERE user_id=$1 AND status='active'`,[row.user_id]);
      await audit(client,"completed");
      return {...row,org};
    });
    if (typeof result === "string") return result;
    try { await deliver(result,"password_changed"); }
    catch { await withAuthTransaction(client => audit(client,"delivery_failed")); }
    return "success";
  } finally { secret?.fill(0); }
}

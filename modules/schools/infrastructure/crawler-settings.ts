import "server-only";
import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { loadEmailSecretBox } from "../../email/server.ts";
import { insertAudit } from "../../audit/server.ts";
import { createApiError, hashRequestPayload } from "../../shared/public.ts";
import { runIdempotentTransaction, type TenantTransaction, type TenantTransactionRunner } from "../../shared/server.ts";

type Actor = { organizationId: string; actorUserId: string };
function invalid(): never { throw createApiError("VALIDATION_FAILED"); }
function object(x: unknown): Record<string, unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x)) return invalid();
  return x as Record<string, unknown>;
}
function integer(x: unknown, min: number, max: number) {
  if (typeof x !== "number" || !Number.isSafeInteger(x) || x < min || x > max) return invalid();
  return x;
}
function bool(x: unknown) { return typeof x === "boolean" ? x : invalid(); }
function model(x: unknown) { return typeof x === "string" && /^[A-Za-z0-9._:/-]{1,100}$/.test(x) ? x : invalid(); }
export function parseCrawlerSettings(input: unknown, save: boolean) {
  const r = object(input);
  const p = object(r.usage_policy);
  if (typeof r.base_url !== "string" || r.base_url.length > 200 || !/^https:\/\//i.test(r.base_url) ||
      /[?#\\\s]/.test(r.base_url)) return invalid();
  let url: URL;
  try { url = new URL(r.base_url); } catch { return invalid(); }
  if (url.username || url.password || !["openai","anthropic"].includes(String(r.provider)) ||
      !(r.reasoning_effort === null || ["none","low","medium","high","xhigh","max"].includes(String(r.reasoning_effort)))) return invalid();
  if (r.api_key !== null && typeof r.api_key !== "string") return invalid();
  const key = typeof r.api_key === "string" ? r.api_key.trim() || null : null;
  if (key && !/^[!-~]{8,512}$/.test(key)) return invalid();
  const version = !save || r.expected_record_version === null ? null : integer(r.expected_record_version,1,2147483647);
  return { key, version, config: {
    enabled: bool(r.enabled), provider: r.provider as string, base_url: r.base_url, model: model(r.model),
    review_model: model(r.review_model), reasoning_effort: r.reasoning_effort as string|null,
    timeout_seconds: integer(r.timeout_seconds,10,600), max_output_tokens: integer(r.max_output_tokens,256,64000),
    usage_policy: { bootstrap_enabled: bool(p.bootstrap_enabled), repair_enabled: bool(p.repair_enabled),
      scheduled_crawl_enabled: bool(p.scheduled_crawl_enabled), max_bootstraps_per_run: integer(p.max_bootstraps_per_run,0,100),
      max_repairs_per_run: integer(p.max_repairs_per_run,0,100), min_days_between_repairs: integer(p.min_days_between_repairs,0,90) }
  }};
}
type Input = ReturnType<typeof parseCrawlerSettings>;
type Row = {id:string;config:Input["config"];ciphertext:Buffer;iv:Buffer;auth_tag:Buffer;key_version:string;
  record_version:number;updated_at:Date;api_key_last4:string;updated_by_display_name:string|null};
async function requireFounder(tx:TenantTransaction,actor:Actor) {
  const result=await tx.query({text:`SELECT m.id FROM access_organization_memberships m
    JOIN access_role_bindings b ON b.membership_id=m.id AND b.organization_id=m.organization_id
    JOIN identity_users u ON u.id=m.user_id
    LEFT JOIN access_trial_members t ON t.membership_id=m.id AND t.organization_id=m.organization_id
    WHERE m.organization_id=$1 AND m.user_id=$2 AND u.status='active' AND m.status='active'
    AND b.status='active' AND CASE WHEN t.membership_id IS NULL THEN b.role='founder'
    ELSE t.status='active' AND t.level='founder' END FOR SHARE OF m,b,u`,values:[actor.organizationId,actor.actorUserId]});
  if(!result.rows.length) throw createApiError("FORBIDDEN");
}
async function read(tx:TenantTransaction) {
  const result = await tx.query<Row>({text:`SELECT s.*, p.display_name AS updated_by_display_name
    FROM schools_crawler_llm_settings s LEFT JOIN access_organization_memberships m
    ON m.organization_id=s.organization_id AND m.user_id=s.updated_by
    LEFT JOIN access_employee_profiles p ON p.membership_id=m.id AND p.organization_id=s.organization_id`});
  return result.rows[0];
}
function decrypt(org:string,row:Row) {
  return loadEmailSecretBox(process.env,"school-crawler-llm").open({organizationId:org,secret:{
    ciphertext:row.ciphertext,iv:row.iv,authTag:row.auth_tag,keyVersion:row.key_version}});
}
export function crawlerTokenMatches(expected:string|undefined,header:string|null) {
  if (!expected || Buffer.byteLength(expected)<32 || !header?.startsWith("Bearer ")) return false;
  const digest = (s:string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(expected),digest(header.slice(7)));
}
export async function internalCrawlerResponse(
  request: Request, token: string | undefined, readConfig: () => Promise<(Input["config"] & {api_key:string}) | null>,
) {
  const headers = {"Cache-Control": "no-store"};
  if (!token || Buffer.byteLength(token) < 32) return new Response(null, {status:404, headers});
  if (!crawlerTokenMatches(token, request.headers.get("authorization"))) return new Response(null, {status:401, headers});
  try {
    const config = await readConfig();
    return config ? Response.json(config, {headers}) : new Response(null, {status:404, headers});
  } catch {
    return new Response(null, {status:503, headers});
  }
}

export class CrawlerSettingsRepository {
  readonly runner:TenantTransactionRunner;
  constructor(runner:TenantTransactionRunner) { this.runner=runner; }
  list(actor:Actor) {
    return this.runner.run(actor, async tx => {
      await requireFounder(tx,actor);
      const row=await read(tx);
      if (!row) return {configured:false,enabled:null,provider:null,base_url:null,api_key_last4:null,model:null,
        review_model:null,reasoning_effort:null,timeout_seconds:null,max_output_tokens:null,usage_policy:null,
        record_version:null,updated_at:null,updated_by_display_name:null};
      return {configured:true,...row.config,api_key_last4:row.api_key_last4,record_version:row.record_version,
        updated_at:row.updated_at.toISOString(),updated_by_display_name:row.updated_by_display_name};
    });
  }
  forWorker(organizationId:string) {
    return this.runner.run({organizationId,actorKind:"worker",actorOpaqueId:"school-crawler",requestId:randomUUID()},async tx=>{
      const row=await read(tx);
      return row ? {...row.config,api_key:decrypt(organizationId,row)} : null;
    });
  }
  keyForTest(actor:Actor,input:Input) {
    return this.runner.run(actor,async tx=>{
      await requireFounder(tx,actor);
      await tx.query({text:`INSERT INTO schools_crawler_llm_probe_budget(organization_id,user_id)
        VALUES($1,$2) ON CONFLICT DO NOTHING`,values:[actor.organizationId,actor.actorUserId]});
      await tx.query({text:"SELECT user_id FROM schools_crawler_llm_probe_budget FOR UPDATE"});
      const budget=await tx.query({text:`WITH recent AS (SELECT ARRAY(SELECT a FROM unnest(attempts) a
        WHERE a>statement_timestamp()-interval '1 minute') AS used FROM schools_crawler_llm_probe_budget)
        UPDATE schools_crawler_llm_probe_budget SET attempts=array_append(recent.used,statement_timestamp())
        FROM recent WHERE cardinality(recent.used)<6 RETURNING user_id`});
      if(!budget.rows.length) throw createApiError("RATE_LIMITED");
      if(input.key) return input.key;
      const row=await read(tx);
      if (!row) return invalid();
      return decrypt(actor.organizationId,row);
    });
  }
  async save(actor:Actor,input:Input,key:string,requestId:string) {
    const stamp=new Date().toISOString();
    const op="schools.crawler_llm_settings.update";
    const nextVersion=(input.version??0)+1;
    const result=await runIdempotentTransaction({runner:this.runner,context:actor,claim:{
      id:randomUUID(),organizationId:actor.organizationId,actorKind:"user",actorOpaqueId:actor.actorUserId,
      operation:op,key,requestHash:hashRequestPayload(input),createdAt:stamp},
      revalidate:tx=>requireFounder(tx,actor),
      execute:async tx=>{
        await tx.query({text:"SELECT pg_advisory_xact_lock(hashtextextended($1,0))",values:[op+actor.organizationId]});
        const row=await read(tx);
        if((row?.record_version??null)!==input.version) throw createApiError("STALE_VERSION");
        if(!row && !input.key) return invalid();
        const sealed=input.key ? loadEmailSecretBox(process.env,"school-crawler-llm").seal({organizationId:actor.organizationId,plaintext:input.key}) : null;
        const id=row?.id??randomUUID();
        await tx.query({text:`INSERT INTO schools_crawler_llm_settings
          (organization_id,id,config,ciphertext,iv,auth_tag,key_version,api_key_last4,record_version,updated_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(organization_id) DO UPDATE SET
          config=excluded.config,ciphertext=excluded.ciphertext,iv=excluded.iv,auth_tag=excluded.auth_tag,
          key_version=excluded.key_version,api_key_last4=excluded.api_key_last4,record_version=excluded.record_version,
          updated_by=excluded.updated_by,updated_at=statement_timestamp()`,values:[actor.organizationId,id,JSON.stringify(input.config),
          sealed?.ciphertext??row!.ciphertext,sealed?.iv??row!.iv,sealed?.authTag??row!.auth_tag,sealed?.keyVersion??row!.key_version,
          input.key?.slice(-4)??row!.api_key_last4,nextVersion,actor.actorUserId]});
        const changed=Object.entries(input.config).filter(([k,v])=>!isDeepStrictEqual(row?.config[k as keyof Input["config"]],v)).map(([k])=>k);
        if(input.key) changed.push("key_replaced");
        await insertAudit(tx,{id:randomUUID(),...actor,actorKind:"user",eventType:op,eventVersion:1,action:"update",
          resourceType:"crawler_llm_settings",resourceId:id,outcome:"succeeded",requestId,occurredAt:stamp,
          beforeHashSha256:null,afterHashSha256:null,metadata:{effect_type:changed.join(".") || "unchanged"}});
        const value={settings_id:id,record_version:nextVersion};
        return {state:"completed",resultReference:id,responseHash:hashRequestPayload(value),updatedAt:stamp,value};
      }});
    return result.status==="executed"?result.value:{settings_id:result.resultReference,record_version:nextVersion};
  }
}

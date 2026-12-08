import { ensureCrawlerIdentity } from '../../identity/server.ts';
import { ensureCrawlerMembership } from '../../access/server.ts';
import 'server-only';
import { randomUUID } from 'node:crypto';
import type { TenantTransaction, TenantTransactionRunner } from '../../shared/server.ts';
import { insertAudit } from '../../audit/server.ts';
import type { parseCrawlerDirectory } from '../domain/crawler-directory.ts';
import { DIRECTORY_CAMPUS_FIELDS } from '../domain/directory-structure.ts';

type Batch = ReturnType<typeof parseCrawlerDirectory>;
type School = Batch['schools'][number];
type Outcome = 'created'|'updated'|'unchanged'|'rejected';
const actorUserId = '51adc7e2-99ae-4e36-a683-a831f9939790';

async function applySchool(tx: TenantTransaction, org: string, batch: Batch, school: School): Promise<Outcome> {
  const existing = (await tx.query<{id:string;origin:string}>({text:
    'SELECT id,origin FROM schools_directory_schools WHERE organization_id=$1 AND edb_number=$2 FOR UPDATE',
    values:[org,school.edb_number]})).rows[0];
  if (existing?.origin === 'manual' || (!existing && !school.fields.school_name_en && !school.fields.school_name_zh)) return 'rejected';
  const id = existing?.id ?? randomUUID();
  const fields = JSON.stringify(school.fields);
  await tx.query({text:"SELECT set_config('app.schools_directory_source',$1,true),set_config('app.schools_directory_time',$2,true)",
    values:[JSON.stringify({kind:'crawler',crawl_id:batch.crawl_id,source_url:school.source_url}),batch.checked_at]});
  if (!existing) {
    await tx.query({text:"INSERT INTO schools_directory_schools(id,organization_id,edb_number,origin,fields) VALUES ($1,$2,$3,'edb',$4)",values:[id,org,school.edb_number,fields]});
  }
  let changed = false;
  for (const campus of school.campuses) {
    const old = (await tx.query<{id:string}>({text:`SELECT id FROM schools_directory_campuses
      WHERE school_id=$1 AND origin='edb' AND fields->>'source_school_key'=$2 AND deleted_at IS NULL`,
      values:[id,campus.source_school_key]})).rows[0];
    const values = JSON.stringify(campus);
    if (old) {
      const update = await tx.query({text:`UPDATE schools_directory_campuses SET fields=fields || $2::jsonb,record_version=record_version+1
        WHERE id=$1 AND NOT fields @> $2::jsonb`,values:[old.id,values]});
      changed ||= Boolean(update.rowCount);
    } else {
      await tx.query({text:"INSERT INTO schools_directory_campuses(id,school_id,organization_id,origin,fields) VALUES ($1,$2,$3,'edb',$4)",
        values:[randomUUID(),id,org,values]});
      changed = true;
    }
  }
  if (!existing || changed) {
    // Keep an explicitly split field split. Split shared fields if the new values diverge.
    await tx.query({text:`INSERT INTO schools_directory_field_modes(school_id,organization_id,field_key,shared)
      SELECT $1,$2,key,count(DISTINCT coalesce(c.fields->key,'null'::jsonb))=1
      FROM unnest($3::text[]) key CROSS JOIN schools_directory_campuses c WHERE c.school_id=$1 AND c.deleted_at IS NULL GROUP BY key
      ON CONFLICT(school_id,field_key) DO UPDATE SET shared=false
      WHERE schools_directory_field_modes.shared AND NOT excluded.shared`,values:[id,org,DIRECTORY_CAMPUS_FIELDS]});
  }
  if (!existing) return 'created';
  const update = await tx.query({text:`UPDATE schools_directory_schools SET fields=fields || $2::jsonb,record_version=record_version+1
    WHERE id=$1 AND ($3 OR NOT fields @> $2::jsonb)`,values:[id,fields,changed]});
  return update.rowCount ? 'updated' : 'unchanged';
}

export function syncCrawlerDirectory(runner:TenantTransactionRunner,organizationId:string,batch:Batch) {
  const requestId=randomUUID();
  return runner.run({organizationId,actorUserId,requestId}, async tx => {
    await tx.query({text:"SELECT pg_advisory_xact_lock(hashtextextended($1,0))",values:['crawler-directory:'+organizationId]});
    await ensureCrawlerIdentity(tx,actorUserId);
    await ensureCrawlerMembership(tx,actorUserId,organizationId);
    const counts = {created:0,updated:0,unchanged:0,rejected:0};
    for (const school of batch.schools) {
      const key = [organizationId,batch.crawl_id,school.edb_number];
      let outcome = (await tx.query<{outcome:Outcome}>({text:`SELECT outcome FROM schools_directory_sync_receipts
        WHERE organization_id=$1 AND crawl_id=$2 AND edb_number=$3`,values:key})).rows[0]?.outcome;
      if (!outcome) {
        outcome = await applySchool(tx,organizationId,batch,school);
        await tx.query({text:'INSERT INTO schools_directory_sync_receipts VALUES ($1,$2,$3,$4)',values:[...key,outcome]});
      }
      counts[outcome]++;
    }
    await insertAudit(tx,{id:randomUUID(),organizationId,actorKind:'user',actorUserId,eventType:'schools.directory.crawler_sync',
      eventVersion:1,action:'update',resourceType:'school_directory',resourceId:requestId,outcome:'succeeded',requestId,
      occurredAt:new Date().toISOString(),beforeHashSha256:null,afterHashSha256:null,
      metadata:{effect_type:Object.entries(counts).map(([k,v])=>k+':'+v).join('.')}});
    return counts;
  });
}

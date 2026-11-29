import "server-only";
import { randomUUID } from 'node:crypto';
import { evaluateTrialAccess, type K12BusinessCategory } from '../../access/public.ts';
import { loadTrialPrincipal } from '../../access/server.ts';
import { buildAtomicMutationEffects, buildAuditEvent, buildOutboxMessage } from '../../audit/public.ts';
import { appendAtomicMutationEffects } from '../../audit/server.ts';
import type { AccessContext } from '../../access/public.ts';
import { createApiError, hashRequestPayload, validateIdempotencyKey } from '../../shared/public.ts';
import { getApplicationTenantRunner, runIdempotentTransaction, IdempotencyExecutionError, type TenantTransaction, type TenantTransactionRunner } from '../../shared/server.ts';

export type SchoolResult = 'waitlisted' | 'accepted' | 'rejected';
export async function recordSchoolResult(input: { actor: AccessContext; caseId: string; targetId: string; state: SchoolResult; expectedVersion: number; date: string; source: string; reference: string; requestId: string; key: string }, runner: TenantTransactionRunner = getApplicationTenantRunner()) {
  try { validateIdempotencyKey(input.key); } catch { throw createApiError('VALIDATION_FAILED'); }
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(!uuid.test(input.caseId)||!uuid.test(input.targetId)||!['waitlisted','accepted','rejected'].includes(input.state)||!Number.isSafeInteger(input.expectedVersion)||input.expectedVersion<1||!/^\d{4}-\d{2}-\d{2}$/.test(input.date)||!Number.isFinite(Date.parse(input.date))||new Date(input.date).toISOString().slice(0,10)!==input.date||!['official_portal','official_letter','advisor_attested'].includes(input.source)||!input.reference.trim()||input.reference.length>4000)throw createApiError('VALIDATION_FAILED');
  const now=new Date().toISOString(), factId=randomUUID(), outcomeId=randomUUID();
  const context={organizationId:input.actor.organizationId,actorKind:'user' as const,actorOpaqueId:input.actor.userId,actorUserId:input.actor.userId,requestId:input.requestId};
  async function authorize(tx:TenantTransaction) {
    const principal=await loadTrialPrincipal(adapt(tx),{organizationId:context.organizationId,userId:input.actor.userId,lock:true});
    const row=(await tx.query<{business_category:K12BusinessCategory|null;stage:string;workflow_status:string}>({text:'SELECT business_category,stage,workflow_status FROM cases_service_cases WHERE id=$1 AND organization_id=$2 FOR UPDATE',values:[input.caseId,context.organizationId]})).rows[0];
    if(!principal||!row||principal.level!==input.actor.trialPrincipal?.level||!evaluateTrialAccess(principal,'case.manage',{organizationId:context.organizationId,category:row.business_category}).allowed)throw createApiError('NOT_FOUND');
    const binding=await tx.query({text:"SELECT id FROM access_role_bindings WHERE organization_id=$1 AND user_id=$2 AND role=$3 AND status='active' FOR SHARE",values:[context.organizationId,input.actor.userId,principal.level]});
    if(binding.rows.length!==1)throw createApiError('NOT_FOUND');
    if(row.stage==='closed'||row.workflow_status!=='active')throw createApiError('CONFLICT');
  }
  try {
    const result=await runIdempotentTransaction({runner,context,
      claim:{id:randomUUID(),organizationId:context.organizationId,actorKind:'user',actorOpaqueId:input.actor.userId,operation:'cases.school_result.record',key:input.key,requestHash:hashRequestPayload({caseId:input.caseId,targetId:input.targetId,state:input.state,expectedVersion:input.expectedVersion,date:input.date,source:input.source,reference:input.reference}),createdAt:now},
      revalidate:authorize, execute:async tx=>{
        const target=(await tx.query<{state:string;record_version:string|number;current_assignment_id:string|null}>({text:'SELECT state,record_version,current_assignment_id FROM cases_school_targets WHERE id=$1 AND organization_id=$2 AND service_case_id=$3 FOR UPDATE',values:[input.targetId,context.organizationId,input.caseId]})).rows[0];
        if(!target)throw createApiError('NOT_FOUND');
        if(Number(target.record_version)!==input.expectedVersion)throw createApiError('STALE_VERSION');
        if(!(['submitted','interview'].includes(target.state)||(target.state==='waitlisted'&&input.state!=='waitlisted')))throw createApiError('CONFLICT');
        const previous=(await tx.query<{id:string;revision_number:number}>({text:'SELECT id,revision_number FROM cases_case_outcomes WHERE organization_id=$1 AND school_target_id=$2 AND superseded_at IS NULL FOR UPDATE',values:[context.organizationId,input.targetId]})).rows[0];
        if(previous)await tx.query({text:'UPDATE cases_case_outcomes SET superseded_at=$1,superseded_by_outcome_id=$2,supersession_reason=$3,record_version=record_version+1,updated_at=GREATEST(updated_at,$1::timestamptz) WHERE id=$4',values:[now,outcomeId,'school_result_updated',previous.id]});
        await tx.query({text:`INSERT INTO cases_case_outcomes (id,organization_id,service_case_id,school_target_id,outcome_code,outcome_date,evidence_json,source,actor_user_id,revision_number,previous_outcome_id) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)`,values:[outcomeId,context.organizationId,input.caseId,input.targetId,input.state,input.date,JSON.stringify({source_reference:input.reference}),input.source,input.actor.userId,(previous?.revision_number??0)+1,previous?.id??null]});
        await tx.query({text:`INSERT INTO cases_school_target_transition_facts (id,organization_id,service_case_id,school_target_id,transition_kind,from_state,to_state,actor_user_id,assignment_id,from_record_version,to_record_version,occurred_at) VALUES ($1,$2,$3,$4,'workflow',$5,$6,$7,$8,$9,$10,$11)`,values:[factId,context.organizationId,input.caseId,input.targetId,target.state,input.state,input.actor.userId,target.current_assignment_id,input.expectedVersion,input.expectedVersion+1,now]});
        await tx.query({text:"SELECT set_config('app.target_workflow_transition','authorized',true)"});
        await tx.query({text:'UPDATE cases_school_targets SET state=$1,record_version=record_version+1,updated_at=GREATEST(updated_at,$2::timestamptz) WHERE id=$3 AND organization_id=$4',values:[input.state,now,input.targetId,context.organizationId]});
        await tx.query({text:"SELECT set_config('app.target_workflow_transition','',true)"});
        const auditId=randomUUID(), eventType='cases.school_result_recorded';
        const effects=buildAtomicMutationEffects({audit:buildAuditEvent({id:auditId,organizationId:context.organizationId,actorUserId:input.actor.userId,actorKind:'user',eventType,eventVersion:1,action:'transition',resourceType:'SchoolTarget',resourceId:input.targetId,outcome:'succeeded',requestId:input.requestId,occurredAt:now,metadata:{effect_type:eventType,record_version:input.expectedVersion+1,status:input.state}}),outbox:buildOutboxMessage({id:randomUUID(),auditEventId:auditId,organizationId:context.organizationId,aggregateType:'SchoolTarget',aggregateId:input.targetId,eventType,eventVersion:1,idempotencyKey:`school-result-${factId}`,requestId:input.requestId,payload:{aggregate_id:input.targetId,effect_type:eventType,operation:'cases.school_result.record',record_version:input.expectedVersion+1,request_id:input.requestId,status:input.state},availableAt:now,createdAt:now})});
        await appendAtomicMutationEffects(adapt(tx),effects);
        const value={target_id:input.targetId,state:input.state,record_version:input.expectedVersion+1};
        return {state:'completed' as const,resultReference:factId,responseHash:hashRequestPayload(value),updatedAt:now,value};
      }});
    if(result.status==='executed')return result.value;
    return runner.run(context,async tx=>{await authorize(tx);const row=(await tx.query<{to_state:SchoolResult;to_record_version:number|string}>({text:'SELECT to_state,to_record_version FROM cases_school_target_transition_facts WHERE id=$1 AND organization_id=$2 AND service_case_id=$3 AND school_target_id=$4',values:[result.resultReference,context.organizationId,input.caseId,input.targetId]})).rows[0];if(!row)throw createApiError('CONFLICT');const value={target_id:input.targetId,state:row.to_state,record_version:Number(row.to_record_version)};if(hashRequestPayload(value)!==result.responseHash)throw createApiError('CONFLICT');return value;});
  }catch(error){if(error instanceof IdempotencyExecutionError)throw createApiError('CONFLICT');throw error;}
}
function adapt(tx:TenantTransaction){return {query:async <Row extends Record<string,unknown>>(text:string,values?:readonly unknown[])=>{const result=await tx.query<Row>({text,values});return {rows:result.rows,rowCount:result.rowCount??result.rows.length};}};}

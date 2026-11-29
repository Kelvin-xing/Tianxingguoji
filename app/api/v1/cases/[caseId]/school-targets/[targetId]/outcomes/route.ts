import { requireApiRequestAccessContext } from '@/app/api/v1/request-access';
import { recordSchoolResult, type SchoolResult } from '@/modules/cases/server';
import { createApiError, handleApiRequest } from '@/modules/shared/public';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request, context:{params:Promise<{caseId:string;targetId:string}>}) {
 return handleApiRequest(request,async requestContext=>{
  const actor=await requireApiRequestAccessContext();
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')throw createApiError('INVALID_REQUEST');
  let body:unknown;try{body=await request.json()}catch{throw createApiError('INVALID_REQUEST')}
  if(!body||typeof body!=='object'||Array.isArray(body))throw createApiError('VALIDATION_FAILED');
  const b=body as Record<string,unknown>;
  if(Object.keys(b).sort().join(',')!=='expected_record_version,outcome_date,source,source_reference,state'||typeof b.expected_record_version!=='number'||typeof b.outcome_date!=='string'||typeof b.source!=='string'||typeof b.source_reference!=='string'||typeof b.state!=='string')throw createApiError('VALIDATION_FAILED');
  const key=request.headers.get('idempotency-key');if(!key)throw createApiError('INVALID_REQUEST');
  return recordSchoolResult({actor,...await context.params,expectedVersion:b.expected_record_version,state:b.state as SchoolResult,date:b.outcome_date,source:b.source,reference:b.source_reference,requestId:requestContext.requestId,key});
 });
}

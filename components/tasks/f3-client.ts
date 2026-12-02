import { expectRecord, requestApi, expectReceipt, type ApiRequestBody } from '@/lib/api/client'

export function getCaseF3(caseId: string, section: 'applications' | 'interviews') { return requestApi({ path: `/api/v1/cases/${encodeURIComponent(caseId)}/school-targets` as `/${string}` }, (value) => { const root = expectRecord(value); return { ...root, items: Array.isArray(root.items) ? root.items : [] } }) }
export function completeCaseAction(caseId: string, action: 'close', body: ApiRequestBody) { return requestApi({ path: `/api/v1/cases/${encodeURIComponent(caseId)}/${action}` as `/${string}`, method: 'POST', body, idempotencyKey: crypto.randomUUID() }, expectReceipt) }

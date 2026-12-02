'use client';
import { copy, type Copy } from "@/components/ui/copy";
import { useRef, useState, type FormEvent } from 'react';
import { Button, FieldInput, FieldSelect, Notice, TextArea, CopyText } from '@/components/ui/standard';
import { requestApi, expectRecord, ApiClientError } from '@/lib/api/client';
import { useTranslation } from 'react-i18next';
export function SchoolResultForm({caseId,targetId,version,state,onSaved}:{caseId:string;targetId:string;version:number;state:string;onSaved:()=>void}) {
 const {t}=useTranslation();const [editing,setEditing]=useState(false),[pending,setPending]=useState(false),[notice,setNotice]=useState<Copy | null>(null);
 const [result,setResult]=useState(state==='waitlisted'?'accepted':'waitlisted'),[date,setDate]=useState(''),[source,setSource]=useState('official_portal'),[reference,setReference]=useState('');
 const attempt=useRef<{fingerprint:string;key:string}|null>(null),busy=useRef(false);
 async function submit(e:FormEvent){e.preventDefault();if(busy.current)return;const body={state:result,outcome_date:date,source,source_reference:reference.trim(),expected_record_version:version};const fingerprint=JSON.stringify(body);if(attempt.current?.fingerprint!==fingerprint)attempt.current={fingerprint,key:crypto.randomUUID()};busy.current=true;setPending(true);setNotice(null);
 try{await requestApi({path:`/api/v1/cases/${caseId}/school-targets/${targetId}/outcomes`,method:'POST',body,idempotencyKey:attempt.current.key},expectRecord);attempt.current=null;setEditing(false);onSaved();}
 catch(error){setNotice(copy(error instanceof ApiClientError&&error.code==='STALE_VERSION'?'caseFlow.stale':'caseFlow.resultFailed'));}finally{busy.current=false;setPending(false);}}
 if(!editing)return <Button onClick={()=>setEditing(true)}>{t('caseFlow.recordResult')}</Button>;
 return <form onSubmit={submit} className="space-y-3"><label>{t('caseFlow.result')}<FieldSelect value={result} onChange={e=>setResult(e.target.value)} disabled={pending}>{state!=='waitlisted'?<option value="waitlisted">{t('caseFlow.waitlisted')}</option>:null}<option value="accepted">{t('caseFlow.accepted')}</option><option value="rejected">{t('caseFlow.rejected')}</option></FieldSelect></label><label>{t('caseFlow.resultDate')}<FieldInput type="date" required value={date} onChange={e=>setDate(e.target.value)} disabled={pending}/></label><label>{t('caseFlow.source')}<FieldSelect value={source} onChange={e=>setSource(e.target.value)} disabled={pending}><option value="official_portal">{t('caseFlow.portal')}</option><option value="official_letter">{t('caseFlow.letter')}</option><option value="advisor_attested">{t('caseFlow.attested')}</option></FieldSelect></label><label>{t('caseFlow.reference')}<TextArea required maxLength={4000} value={reference} onChange={e=>setReference(e.target.value)} disabled={pending}/></label>{notice?<Notice warning><CopyText value={notice} /></Notice>:null}<div className="ui-actions"><Button type="button" disabled={pending} onClick={()=>setEditing(false)}>{t('caseFlow.cancel')}</Button><Button type="submit" variant="primary" disabled={pending}>{t('caseFlow.saveResult')}</Button></div></form>;
}

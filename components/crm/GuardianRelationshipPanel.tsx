'use client';
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { Page, Empty, FilledData, Tag, PageHeader, RouteTabs, Confirm, FieldInput, FieldSelect, Button, Card, CopyText } from '@/components/ui/standard';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { NewGuardianRelationshipForm } from './NewGuardianRelationshipForm';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { getWorkspaceAccessSnapshot } from '@/modules/access/client';
import { getStudent, getGuardianRelationships, searchGuardians, attachGuardianRelationship, handoffPrimaryGuardian, endGuardianRelationship, classifyGuardianRelationshipFailure, RELATIONSHIP_TYPES, type GuardianRelationshipsView, type GuardianContactHint, type RelationshipType } from '@/modules/crm/client';
function relationshipLabelMap(): Record<RelationshipType, string> {
    return Object.fromEntries(RELATIONSHIP_TYPES.map(type => [type, i18n.t(`guardianRelationshipType.${type}`)])) as Record<RelationshipType, string>;
}
type Action = {
    kind: 'attach';
    guardianId: string;
    relationshipType: RelationshipType;
    description: string;
    legal: boolean;
    emergency: boolean;
    billing: boolean;
    consent: boolean;
} | {
    kind: 'handoff';
    guardianId: string;
    version: number;
} | {
    kind: 'end';
    relationshipId: string;
    version: number;
};
export function GuardianRelationshipPanel({ studentId }: {
    readonly studentId: string;
}) {
    const { t } = useTranslation();
    const labels = relationshipLabelMap();
    const [openPanel, setOpenPanel] = useState<'attach' | 'handoff' | null>(null);
    const [view, setView] = useState<GuardianRelationshipsView | null>(null);
    const [canManage, setCanManage] = useState(false);
    const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'error'>('loading');
    const [notice, setNotice] = useState<Copy | null>(null);
    const [busy, setBusy] = useState(false);
    const locked = useRef(false);
    const attempt = useRef<{
        fingerprint: string;
        key: string;
    } | null>(null);
    const [query, setQuery] = useState('');
    const [searched, setSearched] = useState(false);
    const [candidates, setCandidates] = useState<readonly GuardianContactHint[]>([]);
    const [selected, setSelected] = useState('');
    const [relationshipType, setRelationshipType] = useState<RelationshipType>('parent');
    const [description, setDescription] = useState('');
    const [legal, setLegal] = useState(false);
    const [emergency, setEmergency] = useState(false);
    const [billing, setBilling] = useState(false);
    const [consent, setConsent] = useState(false);
    const [successor, setSuccessor] = useState('');
    const [confirmed, setConfirmed] = useState(false);
    const [endTarget, setEndTarget] = useState('');
    const refresh = useCallback(async (signal?: AbortSignal) => {
        const [next, access, student] = await Promise.all([getGuardianRelationships(studentId, signal), getWorkspaceAccessSnapshot(signal), getStudent(studentId, signal)]);
        if (signal?.aborted)
            return;
        setView(next);
        setCanManage(access.capabilities.includes('students.guardians.manage') && student.status === 'active');
        setState('ready');
        setCandidates([]);
        setSelected('');
        setSearched(false);
        setSuccessor('');
        setConfirmed(false);
        setEndTarget('');
    }, [studentId, setView, setCanManage, setState, setCandidates, setSelected, setSearched, setSuccessor, setConfirmed, setEndTarget]);
    function failure(error: unknown) {
        const kind = classifyGuardianRelationshipFailure(error);
        if (['forbidden', 'not_found', 'unauthenticated'].includes(kind)) {
            setView(null);
            setCandidates([]);
            setCanManage(false);
            setState('denied');
            return;
        }
        setNotice(kind === 'stale' ? copy("studentUi.guardianPanel.stale") : kind === 'validation' ? copy("studentUi.guardianPanel.validation") : kind === 'conflict' ? copy("studentUi.guardianPanel.conflict") : copy("studentUi.guardianPanel.unavailable"));
    }
    useEffect(() => { const controller = new AbortController(); void Promise.resolve().then(() => refresh(controller.signal)).catch(error => { if (!controller.signal.aborted) {
        setState('error');
        failure(error);
    } }); return () => controller.abort(); }, [refresh]);
    async function search(event: FormEvent) {
        event.preventDefault();
        if (locked.current)
            return;
        locked.current = true;
        setBusy(true);
        setNotice(null);
        setCandidates([]);
        setSelected('');
        setSearched(false);
        try {
            setCandidates(await searchGuardians(studentId, query));
            setSearched(true);
        }
        catch (error) {
            failure(error);
        }
        finally {
            locked.current = false;
            setBusy(false);
        }
    }
    async function mutate(action: Action) {
        if (locked.current || !canManage)
            return;
        locked.current = true;
        setBusy(true);
        setNotice(null);
        const fingerprint = JSON.stringify(action);
        if (attempt.current?.fingerprint !== fingerprint)
            attempt.current = { fingerprint, key: `guardian-${crypto.randomUUID()}` };
        const key = attempt.current.key;
        try {
            if (action.kind === 'attach')
                await attachGuardianRelationship(studentId, { guardian_id: action.guardianId, relationship_type: action.relationshipType, relationship_description: action.relationshipType === 'other' ? action.description.trim() : null, is_legal_guardian: action.legal, is_emergency_contact: action.emergency, is_billing_contact: action.billing, notification_consent: action.consent }, key);
            else if (action.kind === 'handoff')
                await handoffPrimaryGuardian(studentId, action.guardianId, action.version, key);
            else
                await endGuardianRelationship(studentId, action.relationshipId, action.version, key);
            attempt.current = null;
            await refresh();
            setNotice(action.kind === 'attach' ? copy("studentUi.guardianPanel.attached") : action.kind === 'handoff' ? copy("studentUi.guardianPanel.handedOff") : copy("studentUi.guardianPanel.ended"));
        }
        catch (error) {
            failure(error);
        }
        finally {
            locked.current = false;
            setBusy(false);
        }
    }
    async function reload() { if (locked.current)
        return; locked.current = true; setBusy(true); try {
        await refresh();
        attempt.current = null;
        setNotice(copy("studentUi.guardianPanel.reloaded"));
    }
    catch (error) {
        failure(error);
    }
    finally {
        locked.current = false;
        setBusy(false);
    } }
    if (state === 'loading')
        return <Page><Card><Empty title={i18n.t("studentUi.guardianPanel.loading")} /></Card></Page>;
    if (state === 'denied')
        return <Page><Card><Empty title={i18n.t("studentUi.guardianPanel.denied")} action={<Link href="/students" className="ui-button ui-secondary">{i18n.t("studentUi.guardianPanel.backToList")}</Link>} /></Card></Page>;
    if (state === 'error' || !view)
        return <Page><Card><Empty title={i18n.t("studentUi.guardianPanel.loadFailed")} action={<Button type="button" disabled={busy} onClick={() => void reload()}>{i18n.t("studentUi.reload")}</Button>} /></Card></Page>;
    const primary = view.relationships.find(row => row.is_primary_contact);
    return <div className="ui-page ui-standard">
    <Link href={`/students/${studentId}`} className="ui-back">{i18n.t("studentUi.guardianPanel.backToStudent")}</Link>
    <PageHeader title={view.student.display_name} description={i18n.t("studentUi.guardianPanel.description")}/>
    <RouteTabs label={t('studentUi.sections')} items={[{ href: `/students/${studentId}`, label: t('studentUi.profile') }, { href: `/students/${studentId}/guardians`, label: t('studentUi.guardians'), current: true }]}/>
    {notice ? <p role="status" className="ui-notice"><CopyText value={notice} /></p> : null}
    <Button type="button" variant="secondary" className="ui-fit" disabled={busy} onClick={() => void reload()}>{i18n.t("studentUi.reloadLatest")}</Button>
    <Card className="" aria-labelledby="current-relationships-heading"><h3 id="current-relationships-heading" className="ui-card-title">{i18n.t("studentUi.guardianPanel.current")}</h3><div className="space-y-3 mt-4">{view.relationships.map(row => <article className="ui-inset ui-stack" key={row.relationship_id}>
      <div className="ui-card-heading"><strong>{row.guardian.display_name}</strong><Tag tone={row.is_primary_contact ? 'primary' : 'neutral'}>{row.is_primary_contact ? i18n.t("studentUi.detail.primaryContact") : i18n.t("studentUi.detail.linkedGuardian")}</Tag></div>
      <FilledData missingLabel={count => t('caseUi.missing', {count})} items={[{ label: i18n.t("studentUi.guardianPanel.relationshipType"), value: labels[row.relationship_type], filled: true }, { label: i18n.t("studentUi.detail.contact"), value: [row.guardian.email_hint, row.guardian.phone_hint].filter(Boolean).join(' · '), filled: Boolean(row.guardian.email_hint || row.guardian.phone_hint) }]} />
      {canManage && !row.is_primary_contact ? <><Button type="button" variant="secondary" className="ui-fit" disabled={busy} onClick={() => setEndTarget(row.relationship_id)}>{i18n.t("studentUi.guardianPanel.endWith", { name: row.guardian.display_name })}</Button>{endTarget === row.relationship_id ? <Confirm title={i18n.t("studentUi.guardianPanel.endConfirmTitle")} onCancel={() => setEndTarget('')} cancelDisabled={busy} confirmDisabled={busy} confirmLabel={i18n.t("studentUi.guardianPanel.endConfirm")} onConfirm={() => void mutate({ kind: 'end', relationshipId: row.relationship_id, version: row.record_version })}><p>{i18n.t("studentUi.guardianPanel.historyKept")}</p></Confirm> : null}</> : null}
    </article>)}</div></Card>
    {canManage ? <><NewGuardianRelationshipForm studentId={studentId} busy={busy} relationshipLabels={labels} onBusy={value => { locked.current = value; setBusy(value); }} onDenied={failure} onCreated={async () => { await refresh(); setNotice(copy("studentUi.guardianPanel.created")); }}/>
    <Card editing={openPanel === 'attach'} className="" aria-labelledby="attach-guardian-heading"><div className="ui-card-heading"><h3 id="attach-guardian-heading" className="ui-card-title">{i18n.t("studentUi.guardianPanel.attachTitle")}</h3><Button type="button" variant="text" disabled={busy} onClick={() => setOpenPanel(openPanel === 'attach' ? null : 'attach')}>{i18n.t("studentUi.guardianPanel.attachTitle")}</Button></div><p className="ui-muted">{i18n.t("studentUi.guardianPanel.attachHint")}</p>
      {openPanel === 'attach' && <><form className="ui-stack" onSubmit={search}><label className="ui-field">{i18n.t("studentUi.guardianPanel.searchLabel")}<FieldInput value={query} onChange={event => { setQuery(event.target.value); setCandidates([]); setSelected(''); setSearched(false); }} minLength={2} maxLength={100} required disabled={busy}/></label><Button variant="secondary" className="ui-fit" disabled={busy} type="submit">{i18n.t("studentUi.guardianPanel.search")}</Button></form>
      {searched && candidates.length === 0 ? <p role="status">{i18n.t("studentUi.guardianPanel.noResults")}</p> : null}
      <form className="ui-stack" onSubmit={event => { event.preventDefault(); void mutate({ kind: 'attach', guardianId: selected, relationshipType, description, legal, emergency, billing, consent }); }}><fieldset disabled={busy} className="grid gap-3">
        {candidates.map(candidate => <label key={candidate.id} className="flex items-start gap-3 border rounded-lg p-4 cursor-pointer"><FieldInput type="radio" name="guardian-candidate" value={candidate.id} checked={selected === candidate.id} onChange={() => setSelected(candidate.id)}/><span>{candidate.display_name}<small>{[candidate.email_hint, candidate.phone_hint].filter(Boolean).join(' · ')}</small></span></label>)}
        <label className="ui-field">{i18n.t("studentUi.guardianPanel.relationshipType")}<FieldSelect aria-label={i18n.t("studentUi.guardianPanel.relationshipType")} value={relationshipType} onChange={event => setRelationshipType(event.target.value as RelationshipType)}>{RELATIONSHIP_TYPES.map(type => <option key={type} value={type}>{labels[type]}</option>)}</FieldSelect></label>
        {relationshipType === 'other' ? <label className="ui-field">{i18n.t("studentUi.guardianPanel.relationshipDescription")}<FieldInput value={description} onChange={event => setDescription(event.target.value)} required maxLength={200}/></label> : null}
        <label><FieldInput type="checkbox" checked={legal} onChange={event => setLegal(event.target.checked)}/> {i18n.t("studentUi.form.legalGuardian")}</label><label><FieldInput type="checkbox" checked={emergency} onChange={event => setEmergency(event.target.checked)}/> {i18n.t("studentUi.form.emergencyContact")}</label><label><FieldInput type="checkbox" checked={billing} onChange={event => setBilling(event.target.checked)}/> {i18n.t("studentUi.guardianPanel.billingContact")}</label><label><FieldInput type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)}/> {i18n.t("studentUi.guardianPanel.consent")}</label>
        <Button type="submit" variant="secondary" className="ui-fit" disabled={!selected || busy}>{i18n.t("studentUi.guardianPanel.attachConfirm")}</Button>
      </fieldset></form></>}</Card>
      <Card editing={openPanel === 'handoff'} className="" aria-labelledby="handoff-primary-heading"><div className="ui-card-heading"><h3 id="handoff-primary-heading" className="ui-card-title">{i18n.t("studentUi.guardianPanel.handoffTitle")}</h3><Button type="button" variant="text" disabled={busy} onClick={() => setOpenPanel(openPanel === 'handoff' ? null : 'handoff')}>{i18n.t("studentUi.guardianPanel.handoffTitle")}</Button></div><p className="ui-muted">{i18n.t("studentUi.guardianPanel.handoffHint")}</p>{openPanel === 'handoff' && <><form className="ui-stack" onSubmit={event => { event.preventDefault(); if (primary && confirmed)
            void mutate({ kind: 'handoff', guardianId: successor, version: primary.record_version }); }}><fieldset disabled={busy} className="grid gap-3"><label className="ui-field">{i18n.t("studentUi.guardianPanel.newPrimary")}<FieldSelect aria-label={i18n.t("studentUi.guardianPanel.newPrimary")} required value={successor} onChange={event => { setSuccessor(event.target.value); setConfirmed(false); }}><option value="">{i18n.t("studentUi.guardianPanel.choose")}</option>{view.relationships.filter(row => !row.is_primary_contact).map(row => <option key={row.guardian.id} value={row.guardian.id}>{row.guardian.display_name}</option>)}</FieldSelect></label><label><FieldInput type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/> {i18n.t("studentUi.guardianPanel.handoffConfirmCheck")}</label><Button variant="secondary" className="ui-fit" type="submit" disabled={busy || !primary || !successor || !confirmed}>{i18n.t("studentUi.guardianPanel.handoffConfirm")}</Button></fieldset></form></>}</Card></> : <p>{i18n.t("studentUi.guardianPanel.readOnly")}</p>}
  </div>;
}

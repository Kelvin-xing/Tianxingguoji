'use client';
import i18n from "i18next";
import { useTranslation } from 'react-i18next';
import { Card, Button, FieldSelect, FieldInput } from "@/components/ui/standard";
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { getWorkspaceAccessSnapshot } from '@/modules/access/client';
import { CaseReferralSourceIdempotencyAttempt, assignCaseReferralSource, caseReferralSourceFingerprint, classifyCaseReferralSourceFailure, getCaseReferralSourceAssignments, type CaseReferralSourceAssignment, type CaseReferralSourceAssignments, } from '@/modules/cases/client';
import { classifyReferralSourceFailure, listReferralSources, type ReferralSource, type ReferralSourceType, } from '@/modules/crm/client';
type LoadState = 'loading' | 'ready' | 'unauthenticated' | 'denied' | 'unavailable';
type Notice = 'success' | 'validation' | 'stale' | 'conflict' | 'denied' | 'unavailable' | null;
export function CaseReferralSourcePanel({ caseId }: {
    readonly caseId: string;
}) {
    const { t } = useTranslation();
    const [editing, setEditing] = useState(false);
    const mounted = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const inFlight = useRef(false);
    const sourceSelect = useRef<HTMLSelectElement | null>(null);
    const attempt = useRef<CaseReferralSourceIdempotencyAttempt | null>(null);
    if (attempt.current === null)
        attempt.current = new CaseReferralSourceIdempotencyAttempt();
    const [state, setState] = useState<LoadState>('loading');
    const [view, setView] = useState<CaseReferralSourceAssignments | null>(null);
    const [activeSources, setActiveSources] = useState<readonly ReferralSource[]>([]);
    const [canAssign, setCanAssign] = useState(false);
    const [selectedSourceId, setSelectedSourceId] = useState('');
    const [confirmedReplacement, setConfirmedReplacement] = useState(false);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState<Notice>(null);
    const load = useCallback(async () => {
        controller.current?.abort();
        const nextController = new AbortController();
        controller.current = nextController;
        setState('loading');
        try {
            const [assignments, access] = await Promise.all([
                getCaseReferralSourceAssignments(caseId, nextController.signal),
                getWorkspaceAccessSnapshot(nextController.signal),
            ]);
            if (!mounted.current || nextController.signal.aborted)
                return;
            const nextCanAssign = access.capabilities.some((item) => String(item) === 'cases.referral_sources.assign');
            const sources = nextCanAssign ? (await listReferralSources('active', nextController.signal)).items : [];
            if (!mounted.current || nextController.signal.aborted)
                return;
            setView(assignments);
            setCanAssign(nextCanAssign);
            setActiveSources(sources);
            setState('ready');
        }
        catch (error) {
            if (!mounted.current || nextController.signal.aborted)
                return;
            const caseFailure = classifyCaseReferralSourceFailure(error);
            const sourceFailure = classifyReferralSourceFailure(error);
            setView(null);
            setActiveSources([]);
            setCanAssign(false);
            setState(caseFailure === 'unauthenticated' || sourceFailure === 'unauthenticated' ? 'unauthenticated'
                : caseFailure === 'forbidden' || sourceFailure === 'forbidden' ? 'denied'
                    : 'unavailable');
        }
        finally {
            if (controller.current === nextController)
                controller.current = null;
        }
    }, [caseId]);
    useEffect(() => {
        mounted.current = true;
        queueMicrotask(() => { if (mounted.current)
            void load(); });
        return () => {
            mounted.current = false;
            controller.current?.abort();
        };
    }, [load]);
    useEffect(() => {
        if (notice === 'success' || notice === 'stale' || notice === 'conflict')
            sourceSelect.current?.focus();
    }, [notice]);
    function changeSelection(value: string) {
        setSelectedSourceId(value);
        setConfirmedReplacement(false);
        setNotice(null);
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (inFlight.current || saving || !canAssign || view === null)
            return;
        if (selectedSourceId === '' || selectedSourceId === view.current?.referral_source_id) {
            setNotice('validation');
            return;
        }
        if (view.current !== null && !confirmedReplacement) {
            setNotice('validation');
            return;
        }
        const draft = {
            referral_source_id: selectedSourceId,
            expected_current_assignment_record_version: view.current?.record_version ?? null,
        } as const;
        inFlight.current = true;
        setSaving(true);
        setNotice(null);
        try {
            const receipt = await assignCaseReferralSource(caseId, draft, attempt.current!.keyFor(caseReferralSourceFingerprint(caseId, draft)));
            const authoritative = await getCaseReferralSourceAssignments(caseId);
            if (authoritative.current?.id !== receipt.id || authoritative.current.record_version !== receipt.record_version) {
                throw new TypeError('Case referral source authority mismatch.');
            }
            if (!mounted.current)
                return;
            attempt.current!.complete();
            setView(authoritative);
            setSelectedSourceId('');
            setConfirmedReplacement(false);
            setNotice('success');
            setEditing(false);
        }
        catch (error) {
            if (!mounted.current)
                return;
            const failure = classifyCaseReferralSourceFailure(error);
            if (failure === 'forbidden' || failure === 'unauthenticated' || failure === 'not_found') {
                setView(null);
                setActiveSources([]);
                setCanAssign(false);
                setSelectedSourceId('');
                setConfirmedReplacement(false);
                setNotice(null);
                setState(failure === 'unauthenticated' ? 'unauthenticated' : 'denied');
                return;
            }
            if (failure === 'stale' || failure === 'conflict') {
                attempt.current!.rotate();
                try {
                    const authoritative = await getCaseReferralSourceAssignments(caseId);
                    if (!mounted.current)
                        return;
                    setView(authoritative);
                    setSelectedSourceId('');
                    setConfirmedReplacement(false);
                    setNotice(failure);
                }
                catch {
                    setView(null);
                    setActiveSources([]);
                    setCanAssign(false);
                    setState('unavailable');
                    setNotice('unavailable');
                }
            }
            else {
                if (failure !== 'unavailable')
                    attempt.current!.rotate();
                setNotice(failure === 'validation' ? 'validation' : 'unavailable');
            }
        }
        finally {
            inFlight.current = false;
            if (mounted.current)
                setSaving(false);
        }
    }
    if (state !== 'ready' || view === null) {
        const title = state === 'loading' ? i18n.t("caseUi.referral.loading")
            : state === 'unauthenticated' ? i18n.t("caseUi.referral.sessionExpired")
                : state === 'denied' ? i18n.t("caseUi.referral.denied")
                    : i18n.t("caseUi.referral.unavailable");
        const detail = state === 'loading' ? i18n.t("caseUi.referral.wait")
            : state === 'unauthenticated' ? i18n.t("caseUi.referral.relogin")
                : state === 'denied' ? i18n.t("caseUi.referral.deniedDetail")
                    : i18n.t("caseUi.referral.unavailableDetail");
        return <Card className="ui-standard" aria-busy={state === 'loading'}><div className="ui-empty"><strong>{title}</strong><div className="mt-1">{detail}</div>{state === 'unavailable' ? <Button type="button" className="mt-3" onClick={() => void load()} variant="secondary">{i18n.t("caseUi.list.reload")}</Button> : null}</div></Card>;
    }
    return (<Card className="ui-standard" editing={editing} aria-labelledby="case-referral-source-title" aria-busy={saving}>
      <div className="mb-5">
        <div className="ui-card-heading"><h3 id="case-referral-source-title" className="ui-card-title">{i18n.t("caseUi.referral.title")}</h3>{canAssign && <Button variant="text" disabled={saving} onClick={() => setEditing(!editing)}>{t(editing ? "caseUi.read" : "caseUi.edit")}</Button>}</div>
        <p className="ui-muted">{i18n.t("caseUi.referral.hint")}</p>
      </div>

      {notice ? <NoticeView notice={notice}/> : null}

      <div className="space-y-5">
        <div>
          <h4 className="ui-muted font-semibold">{i18n.t("caseUi.referral.current")}</h4>
          {view.current ? <AssignmentView assignment={view.current} current/> : <div className="ui-empty py-6"><strong>{i18n.t("caseUi.referral.none")}</strong><div className="mt-1">{i18n.t("caseUi.referral.noneDetail")}</div></div>}
        </div>

        {canAssign && editing ? (<form onSubmit={submit} className="border-t pt-5 space-y-4">
            <div>
              <h4 className="ui-muted font-semibold">{view.current ? i18n.t("caseUi.referral.change") : i18n.t("caseUi.referral.set")}</h4>
              <p className="ui-muted">{i18n.t("caseUi.referral.activeOnly")}</p>
            </div>
            {activeSources.length === 0 ? <div className="ui-notice warning"><Icon name="clock" size={16}/><span>{i18n.t("caseUi.referral.noOptions")}</span></div> : (<label className="ui-field max-w-xl">
                {i18n.t("caseUi.referral.choose")}
                <FieldSelect ref={sourceSelect} value={selectedSourceId} disabled={saving} required onChange={(event) => changeSelection(event.target.value)}>
                  <option value="">{i18n.t("caseUi.referral.placeholder")}</option>
                  {activeSources.map((source) => <option key={source.id} value={source.id} disabled={source.id === view.current?.referral_source_id}>{source.display_name} · {sourceTypeLabel(source.source_type)}</option>)}
                </FieldSelect>
              </label>)}
            {view.current !== null && selectedSourceId !== '' ? (<label className="ui-notice warning max-w-2xl">
                <FieldInput type="checkbox" aria-label={i18n.t("caseUi.referral.confirmLabel")} checked={confirmedReplacement} disabled={saving} onChange={(event) => { setConfirmedReplacement(event.target.checked); setNotice(null); }}/>
                <span>{i18n.t("caseUi.referral.confirm")}</span>
              </label>) : null}
            <Button type="submit" className="" disabled={saving || activeSources.length === 0} aria-busy={saving} variant="primary"><Icon name="check" size={15}/>{saving ? i18n.t("caseUi.referral.saving") : view.current ? i18n.t("caseUi.referral.confirmChange") : i18n.t("caseUi.referral.save")}</Button>
          </form>) : !canAssign ? <div className="ui-notice"><Icon name="lock" size={16}/><span>{i18n.t("caseUi.referral.readOnly")}</span></div> : null}

        <details className="ui-history">
          <summary>{i18n.t("caseUi.referral.history")}</summary>
          <p className="ui-muted">{i18n.t("caseUi.referral.historyHint")}</p>
          {view.history.length === 0 ? <div className="ui-empty py-6">{i18n.t("caseUi.referral.noHistory")}</div> : <ul className="mt-3 divide-y">{view.history.map((item) => <li key={item.id}><AssignmentView assignment={item}/></li>)}</ul>}
        </details>
      </div>
    </Card>);
}
function AssignmentView({ assignment, current = false }: {
    readonly assignment: CaseReferralSourceAssignment;
    readonly current?: boolean;
}) {
  useTranslation();
    return <div className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2"><div className="min-w-0"><strong className="ui-value break-words">{assignment.source_display_name}</strong><div className="ui-muted">{sourceTypeLabel(assignment.source_type)} · {i18n.t("caseUi.referral.sourceVersion", { version: assignment.source_record_version })}</div><div className="ui-muted">{i18n.t("caseUi.referral.started", { date: formatDate(assignment.starts_at) })}{assignment.ends_at ? ` · ${i18n.t("caseUi.referral.ended", { date: formatDate(assignment.ends_at) })}` : ''}</div></div>{current ? <span className="ui-tag primary self-start">{i18n.t("caseUi.referral.inUse")}</span> : <span className="ui-tag self-start">{i18n.t("caseUi.referral.endedTag")}</span>}</div>;
}
function NoticeView({ notice }: {
    readonly notice: Exclude<Notice, null>;
}) {
  useTranslation();
    const success = notice === 'success';
    const message = success ? i18n.t("caseUi.referral.notice.success")
        : notice === 'validation' ? i18n.t("caseUi.referral.notice.validation")
            : notice === 'stale' ? i18n.t("caseUi.referral.notice.stale")
                : notice === 'conflict' ? i18n.t("caseUi.referral.notice.conflict")
                    : notice === 'denied' ? i18n.t("caseUi.referral.notice.denied")
                        : i18n.t("caseUi.referral.notice.unavailable");
    return <div className={success ? 'ui-notice mb-4' : 'ui-notice warning mb-4'} role={success ? 'status' : 'alert'}><Icon name={success ? 'check-circle' : 'x'} size={16}/><span>{message}</span></div>;
}
function sourceTypeLabel(type: ReferralSourceType): string {
    const labels: Readonly<Record<ReferralSourceType, string>> = {
        customer_referral: i18n.t("referralUi.type.customer_referral"), employee_referral: i18n.t("referralUi.type.employee_referral"), school_referral: i18n.t("referralUi.type.school_referral"),
        partner_referral: i18n.t("referralUi.type.partner_referral"), website: i18n.t("referralUi.type.website"), social_media: i18n.t("referralUi.type.social_media"),
        paid_advertising: i18n.t("referralUi.type.paid_advertising"), event: i18n.t("referralUi.type.event"), walk_in: i18n.t("referralUi.type.walk_in"), other: i18n.t("referralUi.type.other"), unknown: i18n.t("referralUi.type.unknown"),
    };
    return labels[type];
}
function formatDate(value: string): string {
    return new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-GB' : 'zh-HK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Hong_Kong' }).format(new Date(value));
}

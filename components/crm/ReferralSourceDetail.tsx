'use client';
import i18n from "i18next";
import { PageHeader, SystemData, DataList, Tag, FieldInput, Button, Card } from '@/components/ui/standard';
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { getWorkspaceAccessSnapshot } from '@/modules/access/client';
import { ReferralSourceIdempotencyAttempt, classifyReferralSourceFailure, deactivateReferralSource, getReferralSource, referralSourceUpdateFingerprint, updateReferralSource, type ReferralSource, type ReferralSourceType, } from '@/modules/crm/client';
type LoadState = 'loading' | 'ready' | 'unauthenticated' | 'denied' | 'not_found' | 'unavailable';
type Notice = 'success' | 'validation' | 'stale' | 'conflict' | 'denied' | 'unavailable' | null;
export function ReferralSourceDetail({ sourceId }: {
    readonly sourceId: string;
}) {
    const { t } = useTranslation();
    const mounted = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const inFlight = useRef(false);
    const attempt = useRef<ReferralSourceIdempotencyAttempt | null>(null);
    const editTrigger = useRef<HTMLButtonElement | null>(null);
    const nameInput = useRef<HTMLInputElement | null>(null);
    if (attempt.current === null)
        attempt.current = new ReferralSourceIdempotencyAttempt();
    const [state, setState] = useState<LoadState>('loading');
    const [source, setSource] = useState<ReferralSource | null>(null);
    const [canManage, setCanManage] = useState(false);
    const [editing, setEditing] = useState(false);
    const [displayName, setDisplayName] = useState('');
    const [description, setDescription] = useState('');
    const [inactivate, setInactivate] = useState(false);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState<Notice>(null);
    const load = useCallback(async () => {
        controller.current?.abort();
        const nextController = new AbortController();
        controller.current = nextController;
        setState('loading');
        try {
            const [nextSource, access] = await Promise.all([
                getReferralSource(sourceId, nextController.signal),
                getWorkspaceAccessSnapshot(nextController.signal),
            ]);
            if (!mounted.current || nextController.signal.aborted)
                return;
            if (!access.capabilities.some((item) => String(item) === 'referral_sources.read')) {
                setState('denied');
                setSource(null);
                return;
            }
            setSource(nextSource);
            setCanManage(access.capabilities.some((item) => String(item) === 'referral_sources.manage'));
            setDisplayName(nextSource.display_name);
            setDescription(nextSource.description ?? '');
            setInactivate(false);
            setState('ready');
        }
        catch (error) {
            if (!mounted.current || nextController.signal.aborted)
                return;
            const failure = classifyReferralSourceFailure(error);
            setSource(null);
            setCanManage(false);
            setState(failure === 'unauthenticated' ? 'unauthenticated' : failure === 'forbidden' ? 'denied' : failure === 'not_found' ? 'not_found' : 'unavailable');
        }
        finally {
            if (controller.current === nextController)
                controller.current = null;
        }
    }, [sourceId]);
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
        if (editing)
            nameInput.current?.focus();
        else if (notice === 'success' || notice === 'stale' || notice === 'conflict')
            editTrigger.current?.focus();
    }, [editing, notice]);
    function cancel() {
        if (saving || source === null)
            return;
        attempt.current!.complete();
        setDisplayName(source.display_name);
        setDescription(source.description ?? '');
        setInactivate(false);
        setNotice(null);
        setEditing(false);
        queueMicrotask(() => editTrigger.current?.focus());
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (inFlight.current || saving || source === null || source.status !== 'active' || !canManage)
            return;
        const nextName = displayName.trim();
        const nextDescription = source.source_type === 'other' ? description.trim() : null;
        const profileChanged = nextName !== source.display_name || nextDescription !== source.description;
        if (nextName.length < 1 || nextName.length > 200 ||
            (source.source_type === 'other' && description.trim().length === 0) ||
            (!profileChanged && !inactivate) || (profileChanged && inactivate)) {
            setNotice('validation');
            return;
        }
        const draft = {
            expected_record_version: source.record_version,
            display_name: nextName,
            source_type: source.source_type,
            description: nextDescription,
        } as const;
        inFlight.current = true;
        setSaving(true);
        setNotice(null);
        try {
            const receipt = inactivate
                ? await deactivateReferralSource(source.id, { expected_record_version: source.record_version, reason_code: 'record.lifecycle.referral_source_deactivated' }, attempt.current!.keyFor(JSON.stringify({ source_id: source.id, action: 'deactivate', expected_record_version: source.record_version })))
                : await updateReferralSource(source.id, draft, attempt.current!.keyFor(referralSourceUpdateFingerprint(source.id, draft)));
            const authoritative = await getReferralSource(source.id);
            if (authoritative.record_version !== receipt.referral_source.record_version) {
                throw new TypeError('ReferralSource authority mismatch.');
            }
            if (!mounted.current)
                return;
            attempt.current!.complete();
            setSource(authoritative);
            setDisplayName(authoritative.display_name);
            setDescription(authoritative.description ?? '');
            setInactivate(false);
            setEditing(false);
            setNotice('success');
            queueMicrotask(() => editTrigger.current?.focus());
        }
        catch (error) {
            if (!mounted.current)
                return;
            const failure = classifyReferralSourceFailure(error);
            if (failure === 'forbidden' || failure === 'unauthenticated' || failure === 'not_found') {
                setSource(null);
                setCanManage(false);
                setEditing(false);
                setDisplayName('');
                setDescription('');
                setNotice(null);
                setState(failure === 'unauthenticated' ? 'unauthenticated' : failure === 'not_found' ? 'not_found' : 'denied');
                return;
            }
            if (failure === 'stale' || failure === 'conflict') {
                attempt.current!.rotate();
                try {
                    const authoritative = await getReferralSource(source.id);
                    if (!mounted.current)
                        return;
                    setSource(authoritative);
                    setDisplayName(authoritative.display_name);
                    setDescription(authoritative.description ?? '');
                    setInactivate(false);
                    setEditing(false);
                    setNotice(failure);
                }
                catch {
                    setSource(null);
                    setCanManage(false);
                    setEditing(false);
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
    if (state !== 'ready' || source === null) {
        const content = state === 'loading' ? [i18n.t("referralUi.loading"), i18n.t("referralUi.wait")]
            : state === 'unauthenticated' ? [i18n.t("referralUi.sessionExpired"), i18n.t("referralUi.sessionExpiredDetail")]
                : state === 'denied' ? [i18n.t("referralUi.denied"), i18n.t("referralUi.detail.deniedDetail")]
                    : state === 'not_found' ? [i18n.t("referralUi.detail.notFound"), i18n.t("referralUi.detail.notFoundDetail")]
                        : [i18n.t("referralUi.unavailable"), i18n.t("referralUi.retryLater")];
        return <div className="ui-page ui-standard"><Card className="" aria-busy={state === 'loading'}><div className="ui-empty"><strong>{content[0]}</strong><div className="mt-1">{content[1]}</div>{state === 'unauthenticated' ? <Link href="/login" className="ui-button ui-primary mt-3">{i18n.t("referralUi.relogin")}</Link> : null}{state === 'unavailable' ? <Button type="button" variant="secondary" className="ui-fit mt-3" onClick={() => void load()}>{i18n.t("referralUi.reload")}</Button> : null}</div></Card></div>;
    }
    return (<div className="ui-page ui-standard">
      <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
        <Link href="/referral-sources" className="quiet-link">{i18n.t("referralUi.title")}</Link><Icon name="chevron-right" size={14}/><span>{i18n.t("referralUi.detail.crumb")}</span>
      </div>
      <PageHeader title={source.display_name} description={sourceTypeLabel(source.source_type)}><Tag tone={source.status === 'active' ? 'primary' : 'neutral'}>{source.status === 'active' ? i18n.t("referralUi.status.active") : i18n.t("referralUi.status.inactive")}</Tag></PageHeader>

      {notice ? <NoticeView notice={notice}/> : null}

      <Card editing={editing} className="" aria-labelledby="referral-source-details-title" aria-busy={saving}>
        <div className="flex items-start justify-between gap-3 mb-5">
          <div>
            <h3 id="referral-source-details-title" className="ui-card-title">{i18n.t("referralUi.detail.section")}</h3>
            <p className="ui-muted">{i18n.t("referralUi.detail.sectionHint")}</p>
          </div>
          {canManage && source.status === 'active' && !editing ? <Button ref={editTrigger} type="button" variant="text" className="ui-fit" onClick={() => { setNotice(null); setEditing(true); }}><Icon name="settings" size={15}/>{i18n.t("referralUi.detail.edit")}</Button> : null}
        </div>

        {editing ? (<form onSubmit={submit} className="space-y-4">
            <label className="ui-field">{i18n.t("referralUi.displayName")}<FieldInput ref={nameInput} value={displayName} maxLength={200} required disabled={saving} onChange={(event) => { setDisplayName(event.target.value); setNotice(null); }}/></label>
            <div><div className="ui-field">{i18n.t("referralUi.sourceType")}</div><div className="locked-field mt-2">{sourceTypeLabel(source.source_type)}</div></div>
            {source.source_type === 'other' ? <label className="ui-field">{i18n.t("referralUi.otherDescription")}<FieldInput value={description} maxLength={500} required disabled={saving} onChange={(event) => { setDescription(event.target.value); setNotice(null); }}/></label> : null}
            {source.status === 'active' ? (<label className="ui-notice warning">
                <FieldInput type="checkbox" aria-label={i18n.t("referralUi.detail.deactivate")} checked={inactivate} disabled={saving} onChange={(event) => { setInactivate(event.target.checked); setNotice(null); }}/>
                <span><strong>{i18n.t("referralUi.detail.deactivate")}</strong><br />{i18n.t("referralUi.detail.deactivateHint")}</span>
              </label>) : <div className="ui-notice warning"><Icon name="lock" size={16}/><span>{i18n.t("referralUi.detail.inactiveNotice")}</span></div>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="secondary" className="ui-fit" disabled={saving} onClick={cancel}>{i18n.t("referralUi.cancel")}</Button>
              <Button type="submit" variant="primary" className="ui-fit" disabled={saving} aria-busy={saving}><Icon name="check" size={15}/>{saving ? i18n.t("referralUi.detail.saving") : i18n.t("referralUi.detail.save")}</Button>
            </div>
          </form>) : (<DataList items={[{ label: i18n.t("referralUi.displayName"), value: source.display_name }, { label: i18n.t("referralUi.sourceType"), value: sourceTypeLabel(source.source_type) }, ...(source.description ? [{ label: i18n.t("referralUi.otherDescription"), value: source.description }] : [])]}/>)}
      </Card>
      <SystemData><DataList items={[{ label: t('studentUi.sourceId'), value: source.id }, { label: t('studentUi.version'), value: source.record_version }]}/></SystemData>
    </div>);
}
function NoticeView({ notice }: {
    readonly notice: Exclude<Notice, null>;
}) {
  useTranslation();
    const success = notice === 'success';
    const message = success ? i18n.t("referralUi.detail.notice.success")
        : notice === 'validation' ? i18n.t("referralUi.detail.notice.validation")
            : notice === 'stale' ? i18n.t("referralUi.detail.notice.stale")
                : notice === 'conflict' ? i18n.t("referralUi.detail.notice.conflict")
                    : notice === 'denied' ? i18n.t("referralUi.detail.notice.denied")
                        : i18n.t("referralUi.detail.notice.unavailable");
    return <div className={success ? 'ui-notice' : 'ui-notice warning'} role={success ? 'status' : 'alert'} tabIndex={-1}><Icon name={success ? 'check-circle' : 'x'} size={16}/><span>{message}</span></div>;
}
function sourceTypeLabel(type: ReferralSourceType): string {
    const labels: Readonly<Record<ReferralSourceType, string>> = {
        customer_referral: i18n.t("referralUi.type.customer_referral"), employee_referral: i18n.t("referralUi.type.employee_referral"), school_referral: i18n.t("referralUi.type.school_referral"),
        partner_referral: i18n.t("referralUi.type.partner_referral"), website: i18n.t("referralUi.type.website"), social_media: i18n.t("referralUi.type.social_media"),
        paid_advertising: i18n.t("referralUi.type.paid_advertising"), event: i18n.t("referralUi.type.event"), walk_in: i18n.t("referralUi.type.walk_in"), other: i18n.t("referralUi.type.other"), unknown: i18n.t("referralUi.type.unknown"),
    };
    return labels[type];
}

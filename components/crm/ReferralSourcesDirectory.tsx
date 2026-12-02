'use client';
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { PageHeader, Tag, Table, TranslatedText, FieldInput, FieldSelect, Button, Card } from '@/components/ui/standard';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { getWorkspaceAccessSnapshot } from '@/modules/access/client';
import { REFERRAL_SOURCE_STATUSES, REFERRAL_SOURCE_TYPES, ReferralSourceIdempotencyAttempt, classifyReferralSourceFailure, createReferralSource, getReferralSource, listReferralSources, referralSourceCreateFingerprint, type ReferralSource, type ReferralSourceStatus, type ReferralSourceType, } from '@/modules/crm/client';
type LoadState = 'loading' | 'ready' | 'unauthenticated' | 'denied' | 'unavailable';
type Notice = 'success' | 'validation' | 'conflict' | 'denied' | 'unavailable' | null;
type StatusFilter = ReferralSourceStatus | 'all';
export function ReferralSourcesDirectory() {
  useTranslation();
    const mounted = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const submitting = useRef(false);
    const nameInput = useRef<HTMLInputElement | null>(null);
    const attempt = useRef<ReferralSourceIdempotencyAttempt | null>(null);
    if (attempt.current === null)
        attempt.current = new ReferralSourceIdempotencyAttempt();
    const [showCreate, setShowCreate] = useState(false);
    const [state, setState] = useState<LoadState>('loading');
    const [sources, setSources] = useState<readonly ReferralSource[]>([]);
    const [canManage, setCanManage] = useState(false);
    const [filter, setFilter] = useState<StatusFilter>('all');
    const [displayName, setDisplayName] = useState('');
    const [sourceType, setSourceType] = useState<ReferralSourceType>('website');
    const [description, setDescription] = useState('');
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState<Notice>(null);
    const load = useCallback(async (nextFilter: StatusFilter) => {
        controller.current?.abort();
        const nextController = new AbortController();
        controller.current = nextController;
        setState('loading');
        try {
            const [nextSources, access] = await Promise.all([
                listReferralSources(nextFilter === 'all' ? undefined : nextFilter, nextController.signal),
                getWorkspaceAccessSnapshot(nextController.signal),
            ]);
            if (!mounted.current || nextController.signal.aborted)
                return;
            const canRead = access.capabilities.some((item) => String(item) === 'referral_sources.read');
            if (!canRead) {
                setSources([]);
                setCanManage(false);
                setState('denied');
                return;
            }
            setSources(nextSources.items);
            setCanManage(access.capabilities.some((item) => String(item) === 'referral_sources.manage'));
            setState('ready');
        }
        catch (error) {
            if (!mounted.current || nextController.signal.aborted)
                return;
            const failure = classifyReferralSourceFailure(error);
            setSources([]);
            setCanManage(false);
            setState(failure === 'unauthenticated' ? 'unauthenticated' : failure === 'forbidden' ? 'denied' : 'unavailable');
        }
        finally {
            if (controller.current === nextController)
                controller.current = null;
        }
    }, []);
    useEffect(() => {
        mounted.current = true;
        queueMicrotask(() => { if (mounted.current)
            void load(filter); });
        return () => {
            mounted.current = false;
            controller.current?.abort();
        };
    }, [filter, load]);
    useEffect(() => {
        if (notice === 'success')
            nameInput.current?.focus();
    }, [notice]);
    async function submitCreate(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting.current || saving || !canManage)
            return;
        const draft = {
            display_name: displayName.trim(),
            source_type: sourceType,
            description: sourceType === 'other' ? description.trim() : null,
        } as const;
        if (draft.display_name.length < 1 || draft.display_name.length > 200 ||
            (sourceType === 'other' && description.trim().length === 0)) {
            setNotice('validation');
            return;
        }
        submitting.current = true;
        setSaving(true);
        setNotice(null);
        try {
            const fingerprint = referralSourceCreateFingerprint(draft);
            const receipt = await createReferralSource(draft, attempt.current!.keyFor(fingerprint));
            const authoritative = await getReferralSource(receipt.referral_source.id);
            if (authoritative.record_version !== receipt.referral_source.record_version) {
                throw new TypeError('ReferralSource authority mismatch.');
            }
            const nextSources = await listReferralSources(filter === 'all' ? undefined : filter);
            if (!mounted.current)
                return;
            attempt.current!.complete();
            setSources(nextSources.items);
            setDisplayName('');
            setSourceType('website');
            setDescription('');
            setNotice('success');
        }
        catch (error) {
            if (!mounted.current)
                return;
            const failure = classifyReferralSourceFailure(error);
            if (failure === 'forbidden' || failure === 'unauthenticated') {
                setSources([]);
                setCanManage(false);
                setDisplayName('');
                setDescription('');
                setNotice(null);
                setState(failure === 'unauthenticated' ? 'unauthenticated' : 'denied');
                return;
            }
            if (failure !== 'unavailable')
                attempt.current!.rotate();
            setNotice(failure === 'validation' ? 'validation'
                : failure === 'conflict' || failure === 'stale' ? 'conflict'
                    : 'unavailable');
        }
        finally {
            submitting.current = false;
            if (mounted.current)
                setSaving(false);
        }
    }
    return (<div className="ui-page ui-standard">
      <PageHeader title={i18n.t("referralUi.title")} description={i18n.t("referralUi.description")} action={canManage && state === 'ready' ? <Button variant="primary" onClick={() => setShowCreate(value => !value)}>{i18n.t("referralUi.create")}</Button> : undefined}/>


      {canManage && state === 'ready' && showCreate ? (<Card className="" aria-labelledby="create-referral-source-title">
          <div className="mb-4">
            <h3 id="create-referral-source-title" className="ui-card-title">{i18n.t("referralUi.create")}</h3>
            <p className="ui-muted">{i18n.t("referralUi.createHint")}</p>
          </div>
          <form onSubmit={submitCreate} className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(12rem,0.45fr)_auto] gap-3 items-end" aria-busy={saving}>
            <label className="ui-field">
              {i18n.t("referralUi.displayName")}
              <FieldInput ref={nameInput} value={displayName} maxLength={200} required disabled={saving} autoComplete="off" onChange={(event) => { setDisplayName(event.target.value); setNotice(null); }}/>
            </label>
            <label className="ui-field">
              {i18n.t("referralUi.sourceType")}
              <FieldSelect value={sourceType} disabled={saving} onChange={(event) => {
                const nextType = event.target.value as ReferralSourceType;
                setSourceType(nextType);
                if (nextType !== 'other')
                    setDescription('');
                setNotice(null);
            }}>
                {REFERRAL_SOURCE_TYPES.map((type) => <option value={type} key={type}>{sourceTypeLabel(type)}</option>)}
              </FieldSelect>
            </label>
            {sourceType === 'other' ? (<label className="ui-field md:col-span-2">
                {i18n.t("referralUi.otherDescription")}
                <FieldInput value={description} maxLength={500} required disabled={saving} onChange={(event) => { setDescription(event.target.value); setNotice(null); }}/>
              </label>) : null}
            <Button type="submit" variant="secondary" className="ui-fit" disabled={saving} aria-busy={saving}>
              <Icon name="plus" size={15}/>{saving ? i18n.t("referralUi.creating") : i18n.t("referralUi.createSubmit")}
            </Button>
          </form>
          <NoticeView notice={notice}/>
        </Card>) : null}

      <Card className="" aria-busy={state === 'loading'} aria-labelledby="referral-source-list-title">
        <label className="select-field self-start md:self-auto">
          <Icon name="filter" size={15}/>
          <span className="sr-only">{i18n.t("referralUi.statusFilter")}</span>
          <FieldSelect aria-label={i18n.t("referralUi.statusFilter")} value={filter} disabled={state === 'loading'} onChange={(event) => {
            setNotice(null);
            setFilter(event.target.value as StatusFilter);
        }}>
            <option value="all">{i18n.t("referralUi.allStatuses")}</option>
            {REFERRAL_SOURCE_STATUSES.map((status) => (<option value={status} key={status}>{statusLabel(status)}</option>))}
          </FieldSelect>
        </label>

        <div className="mb-4">
          <h3 id="referral-source-list-title" className="ui-card-title">{i18n.t("referralUi.list")}</h3>
          <p className="ui-muted">{i18n.t("referralUi.listHint")}</p>
        </div>
        {state === 'loading' ? <State title={i18n.t("referralUi.loading")} detail={i18n.t("referralUi.wait")}/> : null}
        {state === 'unauthenticated' ? <State title={i18n.t("referralUi.sessionExpired")} detail={i18n.t("referralUi.sessionExpiredDetail")} href="/login"/> : null}
        {state === 'denied' ? <State title={i18n.t("referralUi.denied")} detail={i18n.t("referralUi.deniedDetail")}/> : null}
        {state === 'unavailable' ? <State title={i18n.t("referralUi.unavailable")} detail={i18n.t("referralUi.retryLater")} onRetry={() => void load(filter)}/> : null}
        {state === 'ready' && sources.length === 0 ? <State title={i18n.t("referralUi.empty")} detail={i18n.t("referralUi.emptyDetail")}/> : null}
        {state === 'ready' && sources.length > 0 ? (<Table headings={[i18n.t("referralUi.displayName"), i18n.t("referralUi.statusColumn")]}>
            {sources.map(source => <tr key={source.id}><td><Link href={`/referral-sources/${source.id}`}><strong>{source.display_name}</strong></Link><div className="ui-muted">{sourceTypeLabel(source.source_type)}</div></td><td><Tag tone={source.status === 'active' ? 'primary' : 'neutral'}>{statusLabel(source.status)}</Tag></td></tr>)}
          </Table>) : null}
        {state === 'ready' && <p className="ui-muted"><TranslatedText translationKey="studentUi.countPrefix"/> {sources.length} <TranslatedText translationKey="studentUi.countSuffix"/></p>}
      </Card>
    </div>);
}
function NoticeView({ notice }: {
    readonly notice: Notice;
}) {
  useTranslation();
    if (notice === null)
        return null;
    const message = notice === 'success' ? i18n.t("referralUi.notice.success")
        : notice === 'validation' ? i18n.t("referralUi.notice.validation")
            : notice === 'conflict' ? i18n.t("referralUi.notice.conflict")
                : notice === 'denied' ? i18n.t("referralUi.notice.denied")
                    : i18n.t("referralUi.notice.unavailable");
    return <div className={notice === 'success' ? 'ui-notice mt-4' : 'ui-notice warning mt-4'} role={notice === 'success' ? 'status' : 'alert'}><Icon name={notice === 'success' ? 'check-circle' : 'x'} size={16}/><span>{message}</span></div>;
}
function State({ title, detail, href, onRetry }: {
    readonly title: string;
    readonly detail: string;
    readonly href?: string;
    readonly onRetry?: () => void;
}) {
  useTranslation();
    return <div className="ui-empty"><strong>{title}</strong><div className="mt-1">{detail}</div>{href ? <Link href={href} className="ui-button ui-primary mt-3">{i18n.t("referralUi.relogin")}</Link> : null}{onRetry ? <Button type="button" variant="secondary" className="ui-fit mt-3" onClick={onRetry}>{i18n.t("referralUi.reload")}</Button> : null}</div>;
}
function sourceTypeLabel(type: ReferralSourceType): string {
    const labels: Readonly<Record<ReferralSourceType, string>> = {
        customer_referral: i18n.t("referralUi.type.customer_referral"), employee_referral: i18n.t("referralUi.type.employee_referral"), school_referral: i18n.t("referralUi.type.school_referral"),
        partner_referral: i18n.t("referralUi.type.partner_referral"), website: i18n.t("referralUi.type.website"), social_media: i18n.t("referralUi.type.social_media"),
        paid_advertising: i18n.t("referralUi.type.paid_advertising"), event: i18n.t("referralUi.type.event"), walk_in: i18n.t("referralUi.type.walk_in"), other: i18n.t("referralUi.type.other"), unknown: i18n.t("referralUi.type.unknown"),
    };
    return labels[type];
}
function statusLabel(status: ReferralSourceStatus): string {
    return status === 'active' ? i18n.t("referralUi.status.active") : i18n.t("referralUi.status.inactive");
}

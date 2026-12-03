'use client';
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { PageHeader, Tag, FieldSelect, Button, Card, CopyText } from '@/components/ui/standard';
import Link from 'next/link';
import { DeletionDecisionControl } from './DeletionDecisionControl';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { getWorkspaceAccessSnapshot } from '@/modules/access/client';
import { classifyPendingDeletionFailure, listPendingDeletionRequests, type DeletionEntityType, type PendingDeletionSummary, } from '@/modules/crm/client';
type QueueFilter = 'all' | DeletionEntityType;
type QueueState = {
    readonly kind: 'loading';
} | {
    readonly kind: 'ready';
    readonly items: readonly PendingDeletionSummary[];
} | {
    readonly kind: 'unauthenticated';
} | {
    readonly kind: 'denied';
} | {
    readonly kind: 'unavailable';
};
export function DeletionRequestsQueue() {
  useTranslation();
    const [busy, setBusy] = useState(false);
    const [reviewing, setReviewing] = useState<string | null>(null);
    const [notice, setNotice] = useState<Copy | null>(null);
    const [filter, setFilter] = useState<QueueFilter>('all');
    const [state, setState] = useState<QueueState>({ kind: 'loading' });
    const [reloadToken, setReloadToken] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        void (async () => {
            try {
                const access = await getWorkspaceAccessSnapshot(controller.signal);
                if (!hasCapability(access.capabilities, 'students.deletion.review')) {
                    setState({ kind: 'denied' });
                    return;
                }
                const items = await listPendingDeletionRequests(filter === 'all' ? undefined : filter, controller.signal);
                if (!controller.signal.aborted)
                    setState({ kind: 'ready', items });
            }
            catch (error) {
                if (controller.signal.aborted)
                    return;
                const failure = classifyPendingDeletionFailure(error);
                setState({ kind: failure === 'unauthenticated' ? 'unauthenticated' : failure === 'forbidden' ? 'denied' : 'unavailable' });
            }
        })();
        return () => controller.abort();
    }, [filter, reloadToken]);
    if (state.kind === 'loading')
        return <QueueMessage icon="clock" title={i18n.t("deletionUi.loading")} detail={i18n.t("deletionUi.wait")} busy/>;
    if (state.kind === 'unauthenticated')
        return <QueueMessage icon="lock" title={i18n.t("deletionUi.sessionExpired")} detail={i18n.t("deletionUi.sessionExpiredDetail")} href="/login" action={i18n.t("deletionUi.relogin")}/>;
    if (state.kind === 'denied')
        return <QueueMessage icon="shield" title={i18n.t("deletionUi.denied")} detail={i18n.t("deletionUi.deniedDetail")} href="/students" action={i18n.t("deletionUi.backToStudents")}/>;
    if (state.kind === 'unavailable')
        return <QueueMessage icon="x" title={i18n.t("deletionUi.unavailable")} detail={i18n.t("deletionUi.retryLater")} onRetry={() => { setState({ kind: 'loading' }); setReloadToken((value) => value + 1); }}/>;
    return (<div className="ui-page ui-standard">
      <PageHeader title={i18n.t("deletionUi.title")} description={i18n.t("deletionUi.description")}/>

      {notice ? <p role="status" className="ui-notice"><CopyText value={notice} /></p> : null}
      <Card className="" aria-labelledby="deletion-request-queue-heading">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-5">
          <div>
            <h3 id="deletion-request-queue-heading" className="ui-card-title">{i18n.t("deletionUi.list")}</h3>
            <p className="ui-muted">{i18n.t("deletionUi.listHint")}</p>
          </div>
          <label className="ui-field sm:w-52" htmlFor="deletion-request-filter">
            <span>{i18n.t("deletionUi.entityType")}</span>
            <FieldSelect disabled={busy || reviewing !== null} id="deletion-request-filter" value={filter} onChange={(event) => { setState({ kind: 'loading' }); setFilter(event.target.value as QueueFilter); }}>
              <option value="all">{i18n.t("deletionUi.all")}</option>
              <option value="student">{i18n.t("deletionUi.student")}</option>
              <option value="guardian">{i18n.t("deletionUi.guardian")}</option>
            </FieldSelect>
          </label>
        </div>

        {state.items.length === 0
            ? <div className="ui-empty"><Icon name="check-circle" size={20}/><strong>{i18n.t("deletionUi.empty")}</strong><span>{i18n.t("deletionUi.emptyDetail")}</span></div>
            : <div className="divide-y" style={{ borderColor: 'var(--border)' }}>{state.items.map((item) => <DeletionRequestRow key={`${item.entity_type}:${item.entity_id}`} item={item} busy={busy || (reviewing !== null && reviewing !== item.request_id)} onBusy={setBusy} onReviewing={value => setReviewing(value ? item.request_id : null)} onCompleted={() => { setReviewing(null); setNotice(copy("deletionUi.saved")); setState({ kind: 'loading' }); setReloadToken(value => value + 1); }} onDenied={unauthenticated => { setNotice(null); setState({ kind: unauthenticated ? 'unauthenticated' : 'denied' }); }} onReload={() => { setReviewing(null); setState({ kind: 'loading' }); setReloadToken(value => value + 1); }}/>)}</div>}
        <div className="pt-4 text-xs" style={{ color: 'var(--text-muted)' }} aria-live="polite">{i18n.t("deletionUi.total", { count: state.items.length })}</div>
      </Card>
    </div>);
}
function DeletionRequestRow({ item, ...controls }: Parameters<typeof DeletionDecisionControl>[0]) {
  useTranslation();
    const detailHref = item.entity_type === 'student' ? `/students/${item.entity_id}` : null;
    return (<article className="py-4 first:pt-0 last:pb-0 flex flex-col md:flex-row md:items-center gap-4">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Tag tone="warning">{item.entity_type === 'student' ? i18n.t("deletionUi.student") : i18n.t("deletionUi.guardian")}</Tag>
          <Tag tone="warning">{item.status === 'pending_delete' ? i18n.t("deletionUi.title") : i18n.t("deletionUi.statusUnavailable")}</Tag>

        </div>
        <h4 className="mt-2 text-sm font-semibold break-words" style={{ color: 'var(--text-primary)' }}>{item.display_label}</h4>
        <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>

          <div><dt className="font-medium">{i18n.t("deletionUi.requestedAt")}</dt><dd>{formatDateTime(item.deletion_requested_at)}</dd></div>
        </dl>
      </div>
      <DeletionDecisionControl item={item} {...controls}/>
      {detailHref ? <Link href={detailHref} className="ui-button ui-secondary justify-center shrink-0">{i18n.t("deletionUi.viewStudent")}<Icon name="chevron-right" size={15}/></Link> : null}
    </article>);
}
function QueueMessage({ icon, title, detail, busy, href, action, onRetry }: {
    readonly icon: 'clock' | 'lock' | 'shield' | 'x';
    readonly title: string;
    readonly detail: string;
    readonly busy?: boolean;
    readonly href?: string;
    readonly action?: string;
    readonly onRetry?: () => void;
}) {
  useTranslation();
    return <div className="ui-page ui-standard"><Card className="" aria-busy={busy}><div className="ui-empty"><Icon name={icon} size={20}/><strong>{title}</strong><span>{detail}</span>{href && action ? <Link href={href} className="ui-button ui-primary mt-3">{action}</Link> : null}{onRetry ? <Button type="button" variant="secondary" className="ui-fit mt-3" onClick={onRetry}>{i18n.t("deletionUi.reload")}</Button> : null}</div></Card></div>;
}
function hasCapability(capabilities: readonly unknown[], expected: string): boolean {
    return capabilities.some((capability) => String(capability) === expected);
}
function formatDateTime(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? i18n.t("deletionUi.unavailableValue") : date.toLocaleString(i18n.language === 'en' ? 'en-GB' : 'zh-HK');
}

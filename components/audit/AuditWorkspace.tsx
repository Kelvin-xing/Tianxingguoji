'use client';
import i18n from "i18next";
import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeWorkspaceAuth, type WorkspaceAuthDto } from '@/components/layout/workspace-navigation';
import { Page, PageHeader, Button, Tabs, Table, Tag, Notice, Empty, SystemData } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { ApiClientError, requestApi } from '@/lib/api/client';
import { listAuditEvents, type AuditEventDto, type AuditScope } from './f7-client';
type ViewState = 'loading' | 'ready' | 'empty' | 'denied' | 'unavailable' | 'error';
const PAGE_SIZE = 50;
export function AuditWorkspace() {
    const { t } = useTranslation();
    const [scope, setScope] = useState<AuditScope>('business');
    const [items, setItems] = useState<readonly AuditEventDto[]>([]);
    const [before, setBefore] = useState<string | null>(null);
    const [hasMore, setHasMore] = useState(false);
    const [state, setState] = useState<ViewState>('loading');
    const [loadingMore, setLoadingMore] = useState(false);
    const [requestId, setRequestId] = useState<string | null>(null);
    const [auth, setAuth] = useState<WorkspaceAuthDto | null>(null);
    const itemsRef = useRef<readonly AuditEventDto[]>([]);
    useEffect(() => {
        const controller = new AbortController();
        requestApi({ path: '/api/v1/auth/me', signal: controller.signal }, decodeWorkspaceAuth)
            .then(setAuth)
            .catch(() => undefined);
        return () => controller.abort();
    }, []);
    const load = useCallback(async (nextScope: AuditScope, cursor: string | null, append: boolean) => {
        if (append)
            setLoadingMore(true);
        else
            setState('loading');
        setRequestId(null);
        try {
            const result = await listAuditEvents(nextScope, cursor);
            const nextItems = append ? [...itemsRef.current, ...result.items] : [...result.items];
            itemsRef.current = nextItems;
            setItems(nextItems);
            const nextCursor = result.items.at(-1)?.occurred_at ?? null;
            setBefore(nextCursor);
            setHasMore(result.items.length === PAGE_SIZE);
            setState(nextItems.length === 0 ? 'empty' : 'ready');
        }
        catch (error: unknown) {
            const apiError = error instanceof ApiClientError ? error : null;
            setRequestId(apiError?.requestId ?? null);
            if (apiError?.status === 401 || apiError?.status === 403)
                setState('denied');
            else if (apiError?.status === 503 || apiError?.code === 'SERVICE_UNAVAILABLE')
                setState('unavailable');
            else
                setState('error');
        }
        finally {
            setLoadingMore(false);
        }
    }, []);
    useEffect(() => {
        const task = Promise.resolve().then(() => load(scope, null, false));
        return () => { void task.catch(() => undefined); };
    }, [scope, load]);
    function changeScope(nextScope: AuditScope) {
        if (nextScope === scope || loadingMore)
            return;
        itemsRef.current = [];
        setItems([]);
        setBefore(null);
        setHasMore(false);
        setScope(nextScope);
    }
    function retry() {
        void load(scope, null, false);
    }
    const canReadSecurity = auth?.role === 'founder';
    return <Page>
    <PageHeader title={i18n.t("auditUi.title")} description={i18n.t("auditUi.description")}/>
    <Tabs label={i18n.t("auditUi.scope")} value={scope} onChange={value => changeScope(value as AuditScope)} items={[
            { value: 'business', label: i18n.t("auditUi.scopeBusiness") },
            ...(canReadSecurity ? [{ value: 'security', label: i18n.t("auditUi.scopeSecurity") }] : []),
        ]}/>
    {state === 'loading' && <Notice>{i18n.t("auditUi.loading")}</Notice>}
    {state === 'denied' && <Notice warning>{i18n.t("auditUi.denied")}</Notice>}
    {state === 'unavailable' && <Notice warning>{i18n.t("auditUi.unavailable")}</Notice>}
    {state === 'error' && <Notice warning>{i18n.t("auditUi.loadFailed")}</Notice>}
    {['denied', 'unavailable', 'error'].includes(state) && <Button onClick={retry}>{t('adminUi.reload')}</Button>}
    {state === 'empty' && <Empty title={i18n.t("auditUi.empty")} detail={i18n.t("auditUi.emptyDetail")}/>}
    {state === 'ready' && <>
      <section className="ui-history ui-stack" aria-label={i18n.t("auditUi.list")}>
        <Table headings={[i18n.t("auditUi.occurredAt"), i18n.t("auditUi.event"), i18n.t("auditUi.action"), i18n.t("auditUi.resource"), i18n.t("auditUi.outcome")]}>{items.map(item => <tr key={item.id}>
          <td>{formatDate(item.occurred_at)}</td><td><strong>{auditLabel('module', item.event_type.split('.')[0])}</strong><div className="ui-muted">{item.event_type}</div></td>
          <td>{auditLabel('verb', item.action)}</td><td>{auditLabel('resourceType', item.resource_type)}</td>
          <td><Tag tone={item.outcome === 'succeeded' ? 'primary' : 'warning'}>{outcomeLabel(item.outcome)}</Tag></td>
        </tr>)}</Table>
        <p className="ui-muted">{t('adminUi.recordCount', { count: items.length })}</p>
        {hasMore && <Button onClick={() => void load(scope, before, true)} disabled={loadingMore}>{loadingMore ? i18n.t("auditUi.loadingMore") : i18n.t("auditUi.loadMore")}</Button>}
      </section>
      <SystemData><Table headings={[i18n.t("auditUi.occurredAt"), i18n.t("auditUi.event"), i18n.t("auditUi.resource"), i18n.t("auditUi.actor"), i18n.t("auditUi.requestId"), i18n.t("auditUi.metadata")]}>{items.map(item => <tr key={item.id}>
        <td>{formatDate(item.occurred_at)}</td><td>{item.event_type}</td><td>{item.resource_id}</td>
        <td>{item.actor_user_id ?? i18n.t("auditUi.system")}</td><td>{item.request_id}</td><td>{formatMetadata(item.metadata)}</td>
      </tr>)}</Table></SystemData>
    </>}
    {requestId && <SystemData><p>{requestId}</p></SystemData>}
  </Page>;
}
function formatDate(value: string): string {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString(i18n.language === 'en' ? 'en-GB' : 'zh-HK') : value;
}
function formatMetadata(value: Readonly<Record<string, string | number | boolean | null>>): string {
    const entries = Object.entries(value);
    return entries.length === 0 ? '—' : entries.map(([key, item]) => `${key}: ${item === null ? '—' : String(item)}`).join(' · ');
}
/** Known codes get a readable name; an unknown code is shown as is rather than hidden. The raw event code stays visible for support. */
function auditLabel(group: 'module' | 'verb' | 'resourceType', code: string): string {
    // Compound actions such as "update_member_access" fall back to their leading verb.
    const lead = group === 'verb' ? code.split(/[_.]/)[0] : code;
    return i18n.t(`auditUi.${group}.${code}`, { defaultValue: i18n.t(`auditUi.${group}.${lead}`, { defaultValue: code }) });
}
function outcomeLabel(value: AuditEventDto['outcome']): string {
    if (value === 'succeeded')
        return i18n.t("auditUi.outcomeValue.succeeded");
    if (value === 'denied')
        return i18n.t("auditUi.outcomeValue.denied");
    return i18n.t("auditUi.outcomeValue.failed");
}

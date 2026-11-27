'use client';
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
    <PageHeader title="審計記錄" description="顯示目前身份可查看的追加式操作摘要。"/>
    <Tabs label="審計範圍" value={scope} onChange={value => changeScope(value as AuditScope)} items={[
            { value: 'business', label: '業務操作' },
            ...(canReadSecurity ? [{ value: 'security', label: '安全與帳號' }] : []),
        ]}/>
    {state === 'loading' && <Notice>正在載入審計記錄。只讀取目前身份獲授權的事件摘要。</Notice>}
    {state === 'denied' && <Notice warning>無法查看審計記錄。目前身份沒有查看這個範圍的審計權限。</Notice>}
    {state === 'unavailable' && <Notice warning>審計服務暫時不可用。請稍後重試。</Notice>}
    {state === 'error' && <Notice warning>審計記錄讀取失敗。請保留目前範圍後重試。</Notice>}
    {['denied', 'unavailable', 'error'].includes(state) && <Button onClick={retry}>{t('adminUi.reload')}</Button>}
    {state === 'empty' && <Empty title="目前沒有審計記錄" detail="符合目前授權範圍的事件會顯示在這裡。"/>}
    {state === 'ready' && <>
      <section className="ui-history ui-stack" aria-label="審計事件列表">
        <Table headings={["發生時間", "事件", "動作", "資源", "結果"]}>{items.map(item => <tr key={item.id}>
          <td>{formatDate(item.occurred_at)}</td><td><strong>{item.event_type}</strong></td>
          <td>{item.action}</td><td>{item.resource_type}</td>
          <td><Tag tone={item.outcome === 'succeeded' ? 'primary' : 'warning'}>{outcomeLabel(item.outcome)}</Tag></td>
        </tr>)}</Table>
        <p className="ui-muted">{t('adminUi.recordCount', { count: items.length })}</p>
        {hasMore && <Button onClick={() => void load(scope, before, true)} disabled={loadingMore}>{loadingMore ? '正在載入' : '載入更早記錄'}</Button>}
      </section>
      <SystemData><Table headings={["發生時間", "事件", "資源", "操作人", "請求編號", "附加摘要"]}>{items.map(item => <tr key={item.id}>
        <td>{formatDate(item.occurred_at)}</td><td>{item.event_type}</td><td>{item.resource_id}</td>
        <td>{item.actor_user_id ?? '系統'}</td><td>{item.request_id}</td><td>{formatMetadata(item.metadata)}</td>
      </tr>)}</Table></SystemData>
    </>}
    {requestId && <SystemData><p>{requestId}</p></SystemData>}
  </Page>;
}
function formatDate(value: string): string {
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? new Date(timestamp).toLocaleString('zh-HK') : value;
}
function formatMetadata(value: Readonly<Record<string, string | number | boolean | null>>): string {
    const entries = Object.entries(value);
    return entries.length === 0 ? '—' : entries.map(([key, item]) => `${key}: ${item === null ? '—' : String(item)}`).join(' · ');
}
function outcomeLabel(value: AuditEventDto['outcome']): string {
    if (value === 'succeeded')
        return '成功';
    if (value === 'denied')
        return '拒絕';
    return '失敗';
}

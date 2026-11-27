'use client';
import { useCallback, useEffect, useState } from 'react';
import { listNotifications, markRead, resolveTarget, type NotificationDto } from './f4-client';
import { Card, Table, Tag, Button, Notice, Empty } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { ApiClientError } from '@/lib/api/client';
type State = 'loading' | 'ready' | 'empty' | 'denied' | 'unavailable' | 'error' | 'stale';
export function NotificationsWorkspace() {
    const { t } = useTranslation();
    const [items, setItems] = useState<readonly NotificationDto[]>([]);
    const [state, setState] = useState<State>('loading');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [retry, setRetry] = useState(false);
    const [pending, setPending] = useState<{
        item: NotificationDto;
        key: string;
    } | null>(null);
    const denied = useCallback(() => { setItems([]); setPending(null); setRetry(false); setMessage(null); setState('denied'); }, []);
    const load = useCallback(() => {
        setState('loading');
        setMessage(null);
        void listNotifications().then(value => { setItems(value); setState(value.length ? 'ready' : 'empty'); }).catch((error: unknown) => {
            setItems([]);
            if (isDenied(error))
                denied();
            else
                setState(error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE' ? 'unavailable' : 'error');
        });
    }, [denied]);
    useEffect(() => { const task = Promise.resolve().then(load); return () => { void task.catch(() => { }); }; }, [load]);
    async function read(item: NotificationDto) {
        if (busy)
            return;
        const command = pending ?? { item, key: crypto.randomUUID() };
        if (!pending)
            setPending(command);
        setBusy(true);
        setMessage(null);
        try {
            const receipt = await markRead(command.item.id, command.item.record_version, command.key);
            setItems(current => current.map(value => value.id === receipt.id ? { ...value, status: 'read', record_version: receipt.record_version, allowed_actions: value.allowed_actions.filter(action => action !== 'read') } : value));
            setPending(null);
            setRetry(false);
        }
        catch (error) {
            if (isDenied(error))
                denied();
            else if (error instanceof ApiClientError && ['STALE_VERSION', 'CONFLICT', 'NOT_FOUND'].includes(error.code)) {
                setPending(null);
                setRetry(false);
                setState('stale');
            }
            else {
                setRetry(true);
                setMessage('暫時無法確認已讀結果，請重試原操作。');
            }
        }
        finally {
            setBusy(false);
        }
    }
    async function open(item: NotificationDto) {
        if (busy)
            return;
        setBusy(true);
        setMessage(null);
        try {
            window.location.assign(await resolveTarget(item.id));
        }
        catch (error) {
            if (isDenied(error))
                denied();
            else
                setMessage('目前無法開啟待辦工作區，請稍後重試。');
        }
        finally {
            setBusy(false);
        }
    }
    if (state === 'loading')
        return <Empty title="正在載入通知"/>;
    if (state === 'empty')
        return <Empty title="目前沒有通知" detail="新的提醒會顯示在這裡。"/>;
    if (state === 'denied')
        return <Empty title="無法查看通知" detail="目前帳號沒有查看通知的權限，請重新登入。"/>;
    if (state === 'unavailable')
        return <Empty title="通知服務暫時不可用" detail="請稍後重試。" action={<Button onClick={load}>重新載入</Button>}/>;
    if (state === 'stale')
        return <Empty title="通知資料已更新" detail="請重新載入後再標記已讀。" action={<Button onClick={load}>重新載入</Button>}/>;
    if (state === 'error')
        return <Empty title="通知讀取失敗" action={<Button onClick={load}>重新載入</Button>}/>;
    return <Card aria-label="站內通知">
    {message && <Notice warning>{message}</Notice>}
    {retry && pending && <Button variant="secondary" disabled={busy} onClick={() => void read(pending.item)}>重試已讀操作</Button>}
    <Table headings={[t('workUi.notification'), t('workUi.date'), t('workUi.status'), t('workUi.actions')]}>
      {items.map(item => <tr key={item.id}>
        <td><strong>有待處理事項</strong></td>
        <td><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' })}</time></td>
        <td><Tag tone={item.status === 'unread' ? 'warning' : 'neutral'}>{item.status === 'read' ? '已讀' : '未讀'}</Tag></td>
        <td><div className="ui-actions">
          {item.allowed_actions.includes('resolve_target') && <Button variant="secondary" disabled={busy || retry} onClick={() => void open(item)}>開啟</Button>}
          {item.status === 'unread' && item.allowed_actions.includes('read') && <Button variant="secondary" disabled={busy || retry} onClick={() => void read(item)}>標記為已讀</Button>}
        </div></td>
      </tr>)}
    </Table>
    <p className="ui-muted">{t('workUi.count', { count: items.length })}</p>
  </Card>;
}
function isDenied(error: unknown): boolean { return error instanceof ApiClientError && ['FORBIDDEN', 'UNAUTHENTICATED'].includes(error.code); }

'use client';
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useCallback, useEffect, useState } from 'react';
import { listNotifications, markRead, resolveTarget, type NotificationDto } from './f4-client';
import { Card, Table, Tag, Button, Notice, Empty, CopyText } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { ApiClientError } from '@/lib/api/client';
type State = 'loading' | 'ready' | 'empty' | 'denied' | 'unavailable' | 'error' | 'stale';
export function NotificationsWorkspace() {
    const { t } = useTranslation();
    const [items, setItems] = useState<readonly NotificationDto[]>([]);
    const [state, setState] = useState<State>('loading');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<Copy | null>(null);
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
                setMessage(copy("notificationUi.readUnknown"));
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
                setMessage(copy("notificationUi.openFailed"));
        }
        finally {
            setBusy(false);
        }
    }
    if (state === 'loading')
        return <Empty title={i18n.t("notificationUi.loading")}/>;
    if (state === 'empty')
        return <Empty title={i18n.t("notificationUi.empty")} detail={i18n.t("notificationUi.emptyDetail")}/>;
    if (state === 'denied')
        return <Empty title={i18n.t("notificationUi.denied")} detail={i18n.t("notificationUi.deniedDetail")}/>;
    if (state === 'unavailable')
        return <Empty title={i18n.t("notificationUi.unavailable")} detail={i18n.t("notificationUi.retryLater")} action={<Button onClick={load}>{i18n.t("notificationUi.reload")}</Button>}/>;
    if (state === 'stale')
        return <Empty title={i18n.t("notificationUi.stale")} detail={i18n.t("notificationUi.staleDetail")} action={<Button onClick={load}>{i18n.t("notificationUi.reload")}</Button>}/>;
    if (state === 'error')
        return <Empty title={i18n.t("notificationUi.loadFailed")} action={<Button onClick={load}>{i18n.t("notificationUi.reload")}</Button>}/>;
    return <Card aria-label={i18n.t("notificationUi.list")}>
    {message && <Notice warning><CopyText value={message} /></Notice>}
    {retry && pending && <Button variant="secondary" disabled={busy} onClick={() => void read(pending.item)}>{i18n.t("notificationUi.retryRead")}</Button>}
    <Table headings={[t('workUi.notification'), t('workUi.date'), t('workUi.status'), t('workUi.actions')]}>
      {items.map(item => <tr key={item.id}>
        <td><strong>{i18n.t("notificationUi.actionNeeded")}</strong></td>
        <td><time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString(i18n.language === 'en' ? 'en-GB' : 'zh-HK', { timeZone: 'Asia/Hong_Kong' })}</time></td>
        <td><Tag tone={item.status === 'unread' ? 'warning' : 'neutral'}>{item.status === 'read' ? i18n.t("notificationUi.read") : i18n.t("notificationUi.unread")}</Tag></td>
        <td><div className="ui-actions">
          {item.allowed_actions.includes('resolve_target') && <Button variant="secondary" disabled={busy || retry} onClick={() => void open(item)}>{i18n.t("notificationUi.open")}</Button>}
          {item.status === 'unread' && item.allowed_actions.includes('read') && <Button variant="secondary" disabled={busy || retry} onClick={() => void read(item)}>{i18n.t("notificationUi.markRead")}</Button>}
        </div></td>
      </tr>)}
    </Table>
    <p className="ui-muted">{t('workUi.count', { count: items.length })}</p>
  </Card>;
}
function isDenied(error: unknown): boolean { return error instanceof ApiClientError && ['FORBIDDEN', 'UNAUTHENTICATED'].includes(error.code); }

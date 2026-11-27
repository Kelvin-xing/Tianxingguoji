'use client';
import { useCallback, useEffect, useState } from 'react';
import { StateNotice, Page, PageHeader, Card, Button, ConfirmButton, Input, Tag, FilledData, Notice, SystemData } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { ApiClientError, requestApi } from '@/lib/api/client';
interface EmailSettingsDto {
    readonly configured: boolean;
    readonly provider: 'resend' | null;
    readonly fromEmail: string | null;
    readonly fromName: string | null;
    readonly recordVersion: number | null;
    readonly updatedAt: string | null;
}
export default function EmailSettingsPage() {
    const { t } = useTranslation();
    const [editing, setEditing] = useState(false);
    const [settings, setSettings] = useState<EmailSettingsDto | null>(null);
    const [apiKey, setApiKey] = useState('');
    const [fromEmail, setFromEmail] = useState('');
    const [fromName, setFromName] = useState('天星顧問');
    const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'unavailable' | 'error'>('loading');
    const [saving, setSaving] = useState(false);
    const [attempt, setAttempt] = useState<{
        key: string;
        body: {
            api_key: string;
            from_email: string;
            from_name: string | null;
            expected_record_version: number | null;
        };
    } | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const load = useCallback(() => {
        setState('loading');
        setAttempt(null);
        setMessage(null);
        setApiKey('');
        void requestApi({ path: '/api/v1/email/settings' }, decodeEmailSettings)
            .then((value) => {
            setSettings(value);
            setFromEmail(value.fromEmail ?? '');
            setFromName(value.fromName ?? '天星顧問');
            setApiKey('');
            setState('ready');
        })
            .catch((error) => {
            if (error instanceof ApiClientError && error.code === 'FORBIDDEN')
                setState('denied');
            else if (error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE')
                setState('unavailable');
            else
                setState('error');
        });
    }, []);
    useEffect(() => {
        const controller = new AbortController();
        void requestApi({ path: '/api/v1/email/settings', signal: controller.signal }, decodeEmailSettings)
            .then((value) => {
            setSettings(value);
            setFromEmail(value.fromEmail ?? '');
            setFromName(value.fromName ?? '天星顧問');
            setApiKey('');
            setState('ready');
        })
            .catch((error) => {
            if (controller.signal.aborted)
                return;
            if (error instanceof ApiClientError && error.code === 'FORBIDDEN')
                setState('denied');
            else if (error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE')
                setState('unavailable');
            else
                setState('error');
        });
        return () => controller.abort();
    }, []);
    async function save() {
        if (!attempt && (!settings || !/^re_[A-Za-z0-9_-]{8,252}$/.test(apiKey.trim()) || !/^\S+@\S+\.\S+$/.test(fromEmail.trim()))) {
            setMessage('請輸入有效的 Resend API 密鑰和發件電郵。');
            return;
        }
        const submitted = attempt ?? {
            key: `email-settings-${crypto.randomUUID()}`,
            body: { api_key: apiKey.trim(), from_email: fromEmail.trim().toLowerCase(),
                from_name: fromName.trim() || null, expected_record_version: settings!.recordVersion },
        };
        setAttempt(submitted);
        setSaving(true);
        setMessage(null);
        try {
            await requestApi({ path: '/api/v1/email/settings', method: 'PUT',
                idempotencyKey: submitted.key, body: submitted.body }, decodeMutationReceipt);
            const refreshed = await requestApi({ path: '/api/v1/email/settings' }, decodeEmailSettings);
            setSettings(refreshed);
            setFromEmail(refreshed.fromEmail ?? '');
            setFromName(refreshed.fromName ?? '天星顧問');
            setApiKey('');
            setAttempt(null);
            setMessage('Resend 設定已安全儲存。API 密鑰不會再次顯示。');
            setEditing(false);
        }
        catch (error) {
            if (error instanceof ApiClientError && (error.code === 'STALE_VERSION' || error.code === 'CONFLICT')) {
                setAttempt(null);
                setApiKey('');
                setState('error');
                setMessage('設定已變更，請重新載入後再核對。');
            }
            else if (error instanceof ApiClientError && (error.code === 'FORBIDDEN' || error.code === 'UNAUTHENTICATED')) {
                setAttempt(null);
                setSettings(null);
                setApiKey('');
                setFromEmail('');
                setFromName('');
                setState('denied');
            }
            else if (error instanceof ApiClientError && (error.code === 'INVALID_REQUEST' || error.code === 'VALIDATION_FAILED')) {
                setAttempt(null);
                setMessage('請核對輸入內容後重新儲存。');
            }
            else
                setMessage('儲存結果尚未確認，請重試原設定。');
        }
        finally {
            setSaving(false);
        }
    }
    return <Page>
    <PageHeader title="Resend 郵件設定" description="設定內部使用者邀請郵件的發送服務。"/>
    {state === 'loading' && <StateNotice title="正在載入郵件設定" detail="請稍候。"/>}
    {state === 'denied' && <StateNotice warning title="無法查看郵件設定" detail="你目前沒有管理郵件設定的權限。"/>}
    {state === 'unavailable' && <StateNotice warning title="郵件設定服務暫時不可用" detail="請聯絡系統管理員確認郵件服務設定。" onRetry={load}/>}
    {state === 'error' && <StateNotice warning title="郵件設定讀取失敗" detail={message ?? "請稍後重試。"} onRetry={load}/>}

    {state === 'ready' && settings ? <>
      <Card title="發送服務" editing={editing} action={!editing && <Button variant="text" onClick={() => setEditing(true)}>{t('workUi.edit')}</Button>}>
        <div className="ui-row"><Tag tone={settings.configured ? 'primary' : 'warning'}>{settings.configured ? '已設定' : '未設定'}</Tag></div>
        {!editing ? <FilledData items={[
                    { label: '發件電郵', value: settings.fromEmail, filled: Boolean(settings.fromEmail) },
                    { label: '發件名稱', value: settings.fromName, filled: Boolean(settings.fromName) },
                ]} missingLabel={count => t('caseUi.missing', { count })}/> : <>
          <Input label="發件電郵" aria-label="發件電郵" disabled={saving || attempt !== null} type="email" value={fromEmail} placeholder="accounts@example.com" onChange={event => { setFromEmail(event.target.value); setMessage(null); }}/>
          <p className="ui-muted">必須屬於已在 Resend 驗證的域名。</p>
          <Input label="發件名稱" aria-label="發件名稱" disabled={saving || attempt !== null} value={fromName} maxLength={100} onChange={event => { setFromName(event.target.value); setMessage(null); }}/>
          <p className="ui-muted">{t('adminUi.keyLocation')}</p>
          <div className="ui-actions">
            <Button disabled={saving || attempt !== null} onClick={() => { setEditing(false); setApiKey(''); setFromEmail(settings.fromEmail ?? ''); setFromName(settings.fromName ?? '天星顧問'); setMessage(null); }}>{t('ui.cancel')}</Button>
            <ConfirmButton confirmation={t('adminUi.confirmSettings')} confirmationDetail={<p>{fromName} · {fromEmail}</p>} variant="primary" disabled={saving || (!attempt && (!apiKey.trim() || !fromEmail.trim()))} onClick={() => void save()}>{saving ? '儲存中' : attempt ? '重試原設定' : settings.configured ? '輪換並儲存' : '儲存設定'}</ConfirmButton>
          </div>
        </>}
        {settings.updatedAt && <p className="ui-muted">最後更新：{formatDateTime(settings.updatedAt)}</p>}
        {message && <Notice>{message}</Notice>}
      </Card>
      <SystemData>
        <p>{t('adminUi.recordVersion')}: {settings.recordVersion}</p>
        {settings.provider && <p>{t('adminUi.provider')}: {settings.provider}</p>}
        <p className="ui-muted">API 密鑰只會在儲存時傳送，系統不會回顯原文。</p>
        {editing && <Input label="Resend API 密鑰" aria-label="Resend API 密鑰" disabled={saving || attempt !== null} type="password" value={apiKey} autoComplete="new-password" placeholder={settings.configured ? '輸入新密鑰以輪換目前設定' : 're_…'} onChange={event => { setApiKey(event.target.value); setMessage(null); }}/>}
        <p className="ui-muted">為安全起見，已儲存的密鑰不會顯示。</p>
      </SystemData>
    </> : null}
  </Page>;
}
function decodeEmailSettings(value: unknown): EmailSettingsDto {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid email settings response.');
    const row = value as Record<string, unknown>;
    if (typeof row.configured !== 'boolean' || (row.provider !== null && row.provider !== 'resend') || (row.from_email !== null && typeof row.from_email !== 'string') || (row.from_name !== null && typeof row.from_name !== 'string') || (row.record_version !== null && (!Number.isSafeInteger(row.record_version) || Number(row.record_version) < 1)) || (row.updated_at !== null && typeof row.updated_at !== 'string'))
        throw new TypeError('Invalid email settings response.');
    return { configured: row.configured, provider: row.provider as 'resend' | null, fromEmail: row.from_email as string | null, fromName: row.from_name as string | null, recordVersion: row.record_version as number | null, updatedAt: row.updated_at as string | null };
}
function decodeMutationReceipt(value: unknown): {
    readonly settingsId: string;
} {
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof (value as Record<string, unknown>).settings_id !== 'string')
        throw new TypeError('Invalid email settings receipt.');
    return { settingsId: (value as Record<string, unknown>).settings_id as string };
}
function formatDateTime(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' });
}

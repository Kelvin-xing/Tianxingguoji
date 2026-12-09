'use client';
import { isValidEmail } from "@/modules/shared/client";
import { copy, copyText, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useCallback, useEffect, useState } from 'react';
import { StateNotice, Page, PageHeader, Card, Button, ConfirmButton, Input, Tag, FilledData, Notice, SystemData, CopyText } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { ApiClientError, requestApi } from '@/lib/api/client';
import { formatHkDateTime } from "@/components/ui/format-date";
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
    const [message, setMessage] = useState<Copy | null>(null);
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
        if (!attempt && settings) {
            const problem = !/^re_[A-Za-z0-9_-]{8,252}$/.test(apiKey.trim()) ? "emailUi.settings.apiKeyInvalid"
                : !isValidEmail(fromEmail) ? "emailUi.settings.fromEmailInvalid" : null;
            if (problem) {
                setMessage(copy(problem));
                return;
            }
        }
        if (!attempt && !settings) {
            setMessage(copy("emailUi.settings.validation"));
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
            setMessage(copy("emailUi.settings.saved"));
            setEditing(false);
        }
        catch (error) {
            if (error instanceof ApiClientError && (error.code === 'STALE_VERSION' || error.code === 'CONFLICT')) {
                setAttempt(null);
                setApiKey('');
                setState('error');
                setMessage(copy("emailUi.settings.stale"));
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
                setMessage(copy("emailUi.checkInput"));
            }
            else
                setMessage(copy("emailUi.settings.unknown"));
        }
        finally {
            setSaving(false);
        }
    }
    return <Page>
    <PageHeader title={i18n.t("emailUi.settings.title")} description={i18n.t("emailUi.settings.description")}/>
    {state === 'loading' && <StateNotice title={i18n.t("emailUi.settings.loading")} detail={i18n.t("emailUi.wait")}/>}
    {state === 'denied' && <StateNotice warning title={i18n.t("emailUi.settings.denied")} detail={i18n.t("emailUi.settings.deniedDetail")}/>}
    {state === 'unavailable' && <StateNotice warning title={i18n.t("emailUi.settings.unavailable")} detail={i18n.t("emailUi.contactAdmin")} onRetry={load}/>}
    {state === 'error' && <StateNotice warning title={i18n.t("emailUi.settings.loadFailed")} detail={message ? copyText(message) : i18n.t("emailUi.retryLater")} onRetry={load}/>}

    {state === 'ready' && settings ? <>
      <Card title={i18n.t("emailUi.settings.provider")} editing={editing} action={!editing && <Button variant="text" onClick={() => setEditing(true)}>{t('workUi.edit')}</Button>}>
        <div className="ui-row"><Tag tone={settings.configured ? 'primary' : 'warning'}>{settings.configured ? i18n.t("emailUi.settings.configured") : i18n.t("emailUi.settings.notConfigured")}</Tag></div>
        {!editing ? <FilledData items={[
                    { label: i18n.t("emailUi.settings.fromEmail"), value: settings.fromEmail, filled: Boolean(settings.fromEmail) },
                    { label: i18n.t("emailUi.settings.fromName"), value: settings.fromName, filled: Boolean(settings.fromName) },
                ]} missingLabel={count => t('caseUi.missing', { count })}/> : <>
          <Input label={i18n.t("emailUi.settings.fromEmail")} aria-label={i18n.t("emailUi.settings.fromEmail")} disabled={saving || attempt !== null} type="email" value={fromEmail} placeholder="accounts@example.com" onChange={event => { setFromEmail(event.target.value); setMessage(null); }}/>
          <p className="ui-muted">{i18n.t("emailUi.settings.domainHint")}</p>
          <Input label={i18n.t("emailUi.settings.fromName")} aria-label={i18n.t("emailUi.settings.fromName")} disabled={saving || attempt !== null} value={fromName} maxLength={100} onChange={event => { setFromName(event.target.value); setMessage(null); }}/>
          <p className="ui-muted">{t('adminUi.keyLocation')}</p>
          <div className="ui-actions">
            <Button disabled={saving || attempt !== null} onClick={() => { setEditing(false); setApiKey(''); setFromEmail(settings.fromEmail ?? ''); setFromName(settings.fromName ?? '天星顧問'); setMessage(null); }}>{t('ui.cancel')}</Button>
            <ConfirmButton confirmation={t('adminUi.confirmSettings')} confirmationDetail={<p>{fromName} · {fromEmail}</p>} variant="primary" disabled={saving || (!attempt && (!apiKey.trim() || !fromEmail.trim()))} onClick={() => void save()}>{saving ? i18n.t("emailUi.saving") : attempt ? i18n.t("emailUi.settings.retry") : settings.configured ? i18n.t("emailUi.settings.rotate") : i18n.t("emailUi.settings.save")}</ConfirmButton>
          </div>
        </>}
        {settings.updatedAt && <p className="ui-muted">{i18n.t("emailUi.updatedAt")}{formatDateTime(settings.updatedAt)}</p>}
        {message && <Notice><CopyText value={message} /></Notice>}
      </Card>
      <SystemData>
        <p>{t('adminUi.recordVersion')}: {settings.recordVersion}</p>
        {settings.provider && <p>{t('adminUi.provider')}: {settings.provider}</p>}
        <p className="ui-muted">{i18n.t("emailUi.settings.keyHint")}</p>
        {editing && <Input label={i18n.t("emailUi.settings.apiKey")} aria-label={i18n.t("emailUi.settings.apiKey")} disabled={saving || attempt !== null} type="password" value={apiKey} autoComplete="new-password" placeholder={settings.configured ? i18n.t("emailUi.settings.apiKeyPlaceholder") : 're_…'} onChange={event => { setApiKey(event.target.value); setMessage(null); }}/>}
        <p className="ui-muted">{i18n.t("emailUi.settings.keyHidden")}</p>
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
    return formatHkDateTime(value);
}

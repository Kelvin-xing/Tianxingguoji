'use client';
import { useCallback, useEffect, useState } from 'react';
import { StateNotice, Page, PageHeader, Card, Button, ConfirmButton, Input, TextArea, Tag, FilledData, Notice, SystemData } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { ApiClientError, requestApi } from '@/lib/api/client';
interface EmailTemplateDto {
    readonly templateKind: 'internal_user_invitation';
    readonly templateName: string;
    readonly subject: string;
    readonly bodyText: string;
    readonly customized: boolean;
    readonly recordVersion: number | null;
    readonly updatedAt: string | null;
    readonly defaultSubject: string;
    readonly defaultBodyText: string;
}
export default function EmailTemplatesPage() {
    const { t } = useTranslation();
    const [editing, setEditing] = useState(false);
    const [template, setTemplate] = useState<EmailTemplateDto | null>(null);
    const [subject, setSubject] = useState('');
    const [bodyText, setBodyText] = useState('');
    const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'unavailable' | 'error'>('loading');
    const [saving, setSaving] = useState(false);
    const [attempt, setAttempt] = useState<{
        key: string;
        body: {
            subject: string;
            body_text: string;
            expected_record_version: number | null;
        };
    } | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const load = useCallback(() => {
        setState('loading');
        setAttempt(null);
        setMessage(null);
        void requestApi({ path: '/api/v1/email/templates/internal-user-invitation' }, decodeEmailTemplate)
            .then((value) => {
            setTemplate(value);
            setSubject(value.subject);
            setBodyText(value.bodyText);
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
        void requestApi({ path: '/api/v1/email/templates/internal-user-invitation', signal: controller.signal }, decodeEmailTemplate)
            .then((value) => {
            setTemplate(value);
            setSubject(value.subject);
            setBodyText(value.bodyText);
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
        if (!attempt && (!template || !subject.trim() || subject.trim().length > 160 || !bodyText.trim() || bodyText.trim().length > 4000)) {
            setMessage('請填寫有效的郵件主旨和正文說明。');
            return;
        }
        const submitted = attempt ?? {
            key: `email-template-${crypto.randomUUID()}`,
            body: { subject: subject.trim(), body_text: bodyText.trim(), expected_record_version: template!.recordVersion },
        };
        setAttempt(submitted);
        setSaving(true);
        setMessage(null);
        try {
            await requestApi({ path: '/api/v1/email/templates/internal-user-invitation', method: 'PUT',
                idempotencyKey: submitted.key, body: submitted.body }, decodeMutationReceipt);
            const refreshed = await requestApi({ path: '/api/v1/email/templates/internal-user-invitation' }, decodeEmailTemplate);
            setTemplate(refreshed);
            setSubject(refreshed.subject);
            setBodyText(refreshed.bodyText);
            setAttempt(null);
            setMessage('郵件範本已儲存。');
            setEditing(false);
        }
        catch (error) {
            if (error instanceof ApiClientError && (error.code === 'STALE_VERSION' || error.code === 'CONFLICT')) {
                setAttempt(null);
                setState('error');
                setMessage('範本已變更，請重新載入後再核對。');
            }
            else if (error instanceof ApiClientError && (error.code === 'FORBIDDEN' || error.code === 'UNAUTHENTICATED')) {
                setAttempt(null);
                setTemplate(null);
                setSubject('');
                setBodyText('');
                setState('denied');
            }
            else if (error instanceof ApiClientError && (error.code === 'INVALID_REQUEST' || error.code === 'VALIDATION_FAILED')) {
                setAttempt(null);
                setMessage('請核對輸入內容後重新儲存。');
            }
            else
                setMessage('儲存結果尚未確認，請重試原範本。');
        }
        finally {
            setSaving(false);
        }
    }
    return <Page>
    <PageHeader title="使用者註冊邀請" description="管理邀請郵件的主旨和正文說明。"/>
    {state === 'loading' && <StateNotice title="正在載入郵件範本" detail="請稍候。"/>}
    {state === 'denied' && <StateNotice warning title="無法查看郵件範本" detail="你目前沒有管理郵件範本的權限。"/>}
    {state === 'unavailable' && <StateNotice warning title="郵件範本服務暫時不可用" detail="請聯絡系統管理員確認郵件服務設定。" onRetry={load}/>}
    {state === 'error' && <StateNotice warning title="郵件範本讀取失敗" detail={message ?? "請稍後重試。"} onRetry={load}/>}

    {state === 'ready' && template ? <>
      <Card title="範本內容" editing={editing} action={!editing && <Button variant="text" onClick={() => setEditing(true)}>{t('workUi.edit')}</Button>}>
        <div className="ui-row"><Tag tone="primary">{template.customized ? t('adminUi.customized') : '系統預設'}</Tag></div>
        <p className="ui-muted">確認連結、有效期和按鈕由系統自動加入。</p>
        {!editing ? <FilledData items={[
                    { label: '郵件主旨', value: template.subject, filled: Boolean(template.subject) },
                    { label: '正文說明', value: <span className="ui-preserve-lines">{template.bodyText}</span>, filled: Boolean(template.bodyText) },
                ]} missingLabel={count => t('caseUi.missing', { count })}/> : <>
          <Input label="郵件主旨" aria-label="郵件主旨" disabled={saving || attempt !== null} value={subject} maxLength={160} onChange={event => { setSubject(event.target.value); setMessage(null); }}/>
          <p className="ui-muted">最多 160 個字元。</p>
          <label className="ui-field"><span>正文說明</span><TextArea aria-label="正文說明" disabled={saving || attempt !== null} value={bodyText} maxLength={4000} onChange={event => { setBodyText(event.target.value); setMessage(null); }}/></label>
          <p className="ui-muted">只接受純文字；系統會安全處理換行和特殊字元。</p>
          <div className="ui-actions">
            <Button disabled={saving || attempt !== null} onClick={() => { setEditing(false); setSubject(template.subject); setBodyText(template.bodyText); setMessage(null); }}>{t('ui.cancel')}</Button>
            <ConfirmButton confirmation="還原預設內容" disabled={saving || attempt !== null} onClick={() => { setSubject(template.defaultSubject); setBodyText(template.defaultBodyText); setMessage('已還原為系統預設內容；儲存後才會生效。'); }}>還原預設內容</ConfirmButton>
            <Button variant="primary" disabled={saving || (!attempt && (!subject.trim() || !bodyText.trim()))} onClick={() => void save()}>{saving ? '儲存中' : attempt ? '重試原範本' : '儲存範本'}</Button>
          </div>
        </>}
        {template.updatedAt && <p className="ui-muted">最後更新：{formatDateTime(template.updatedAt)}</p>}
        {message && <Notice>{message}</Notice>}
      </Card>
      <Card title="郵件預覽" aria-label="郵件預覽">
        <p className="ui-muted">收件人看到的內容會包含以下固定安全資訊。</p>
        <div className="ui-inset ui-stack">
          <p className="ui-muted">主旨</p><strong>{subject.trim() || '尚未填寫郵件主旨'}</strong>
          <p className="ui-preserve-lines">{bodyText.trim() || '尚未填寫正文說明'}</p>
          <p>請在邀請有效期前完成帳戶設定。</p>
          <div className="ui-row"><Tag tone="primary">確認並設定帳戶</Tag></div>
        </div>
      </Card>
      <SystemData><p>{t('adminUi.recordVersion')}: {template.recordVersion}</p><p>{template.templateKind}</p></SystemData>
    </> : null}
  </Page>;
}
function decodeEmailTemplate(value: unknown): EmailTemplateDto {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid email template response.');
    const row = value as Record<string, unknown>;
    if (row.template_kind !== 'internal_user_invitation' || typeof row.template_name !== 'string' || typeof row.subject !== 'string' || typeof row.body_text !== 'string' || typeof row.customized !== 'boolean' || (row.record_version !== null && (!Number.isSafeInteger(row.record_version) || Number(row.record_version) < 1)) || (row.updated_at !== null && typeof row.updated_at !== 'string') || typeof row.default_subject !== 'string' || typeof row.default_body_text !== 'string')
        throw new TypeError('Invalid email template response.');
    return { templateKind: row.template_kind, templateName: row.template_name, subject: row.subject, bodyText: row.body_text, customized: row.customized, recordVersion: row.record_version as number | null, updatedAt: row.updated_at as string | null, defaultSubject: row.default_subject, defaultBodyText: row.default_body_text };
}
function decodeMutationReceipt(value: unknown): {
    readonly templateKind: string;
} {
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof (value as Record<string, unknown>).template_kind !== 'string')
        throw new TypeError('Invalid email template receipt.');
    return { templateKind: (value as Record<string, unknown>).template_kind as string };
}
function formatDateTime(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-HK', { timeZone: 'Asia/Hong_Kong' });
}

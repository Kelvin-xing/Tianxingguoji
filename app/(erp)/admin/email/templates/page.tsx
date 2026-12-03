'use client';
import { copy, copyText, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useCallback, useEffect, useRef, useState } from 'react';
import { StateNotice, Page, PageHeader, Card, Button, ConfirmButton, Input, TextArea, Tag, Tabs, FilledData, Notice, SystemData, CopyText } from '@/components/ui/standard';
import { useTranslation } from 'react-i18next';
import { ApiClientError, requestApi } from '@/lib/api/client';
import { formatHkDateTime } from "@/components/ui/format-date";

/**
 * Every system email an administrator can edit. Each kind has its own route with the same
 * shape (identity contract §6.1 adds the two password templates). The fixed safety lines
 * the system appends are shown in the preview, per kind, in the current language.
 */
const TEMPLATES = [
    { kind: 'internal_user_invitation', slug: 'internal-user-invitation', name: 'invitation' },
    { kind: 'password_reset', slug: 'password-reset', name: 'passwordReset' },
    { kind: 'password_changed', slug: 'password-changed', name: 'passwordChanged' },
] as const;
type TemplateKind = (typeof TEMPLATES)[number]['kind'];
type TemplateDefinition = (typeof TEMPLATES)[number];

interface EmailTemplateDto {
    readonly templateKind: TemplateKind;
    readonly templateName: string;
    readonly subject: string;
    readonly bodyText: string;
    readonly customized: boolean;
    readonly recordVersion: number | null;
    readonly updatedAt: string | null;
    readonly defaultSubject: string;
    readonly defaultBodyText: string;
}
type LoadState = 'loading' | 'ready' | 'denied' | 'unavailable' | 'notReady' | 'error';

export default function EmailTemplatesPage() {
    const { t } = useTranslation();
    const [selected, setSelected] = useState<TemplateDefinition>(TEMPLATES[0]);
    const [editing, setEditing] = useState(false);
    const [template, setTemplate] = useState<EmailTemplateDto | null>(null);
    const [subject, setSubject] = useState('');
    const [bodyText, setBodyText] = useState('');
    const [state, setState] = useState<LoadState>('loading');
    const [saving, setSaving] = useState(false);
    const [attempt, setAttempt] = useState<{
        key: string;
        body: {
            subject: string;
            body_text: string;
            expected_record_version: number | null;
        };
    } | null>(null);
    const [message, setMessage] = useState<Copy | null>(null);
    const loadController = useRef<AbortController | null>(null);

    const load = useCallback((definition: TemplateDefinition) => {
        loadController.current?.abort();
        const controller = new AbortController();
        loadController.current = controller;
        setState('loading');
        setTemplate(null);
        setEditing(false);
        setAttempt(null);
        setMessage(null);
        void requestApi({ path: templatePath(definition), signal: controller.signal }, value => decodeEmailTemplate(value, definition.kind))
            .then((value) => {
            if (controller.signal.aborted)
                return;
            setTemplate(value);
            setSubject(value.subject);
            setBodyText(value.bodyText);
            setState('ready');
        })
            .catch((error) => {
            if (controller.signal.aborted)
                return;
            setState(loadFailureState(error));
        });
    }, []);
    useEffect(() => {
        queueMicrotask(() => load(TEMPLATES[0]));
        return () => loadController.current?.abort();
    }, [load]);

    function choose(kind: string) {
        const definition = TEMPLATES.find(item => item.kind === kind);
        // Switching is blocked while a save is in flight so the result lands on the right template.
        if (!definition || definition.kind === selected.kind || saving || attempt !== null)
            return;
        setSelected(definition);
        load(definition);
    }

    async function save() {
        if (!attempt && (!template || !subject.trim() || subject.trim().length > 160 || !bodyText.trim() || bodyText.trim().length > 4000)) {
            setMessage(copy("emailUi.template.validation"));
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
            await requestApi({ path: templatePath(selected), method: 'PUT',
                idempotencyKey: submitted.key, body: submitted.body }, decodeMutationReceipt);
            const refreshed = await requestApi({ path: templatePath(selected) }, value => decodeEmailTemplate(value, selected.kind));
            setTemplate(refreshed);
            setSubject(refreshed.subject);
            setBodyText(refreshed.bodyText);
            setAttempt(null);
            setMessage(copy("emailUi.template.saved"));
            setEditing(false);
        }
        catch (error) {
            if (error instanceof ApiClientError && (error.code === 'STALE_VERSION' || error.code === 'CONFLICT')) {
                setAttempt(null);
                setState('error');
                setMessage(copy("emailUi.template.stale"));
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
                setMessage(copy("emailUi.checkInput"));
            }
            else
                setMessage(copy("emailUi.template.unknown"));
        }
        finally {
            setSaving(false);
        }
    }

    const preview = `emailUi.template.kinds.${selected.name}`;
    return <Page>
    <PageHeader title={i18n.t("emailUi.template.title")} description={i18n.t("emailUi.template.description")}/>
    <Tabs label={i18n.t("emailUi.template.choose")} value={selected.kind} onChange={choose}
        items={TEMPLATES.map(item => ({ value: item.kind, label: i18n.t(`emailUi.template.kinds.${item.name}.label`) }))}/>
    <p className="ui-muted">{i18n.t(`${preview}.purpose`)}</p>
    {state === 'loading' && <StateNotice title={i18n.t("emailUi.template.loading")} detail={i18n.t("emailUi.wait")}/>}
    {state === 'denied' && <StateNotice warning title={i18n.t("emailUi.template.denied")} detail={i18n.t("emailUi.template.deniedDetail")}/>}
    {state === 'unavailable' && <StateNotice warning title={i18n.t("emailUi.template.unavailable")} detail={i18n.t("emailUi.contactAdmin")} onRetry={() => load(selected)}/>}
    {state === 'notReady' && <StateNotice title={i18n.t("emailUi.template.notReady")} detail={i18n.t("emailUi.template.notReadyDetail")}/>}
    {state === 'error' && <StateNotice warning title={i18n.t("emailUi.template.loadFailed")} detail={message ? copyText(message) : i18n.t("emailUi.retryLater")} onRetry={() => load(selected)}/>}

    {state === 'ready' && template ? <>
      <Card title={i18n.t("emailUi.template.content")} editing={editing} action={!editing && <Button variant="text" onClick={() => setEditing(true)}>{t('workUi.edit')}</Button>}>
        <div className="ui-row"><Tag tone="primary">{template.customized ? t('adminUi.customized') : i18n.t("emailUi.template.default")}</Tag></div>
        <p className="ui-muted">{i18n.t(`${preview}.autoHint`)}</p>
        {!editing ? <FilledData items={[
                    { label: i18n.t("emailUi.template.subject"), value: template.subject, filled: Boolean(template.subject) },
                    { label: i18n.t("emailUi.template.body"), value: <span className="ui-preserve-lines">{template.bodyText}</span>, filled: Boolean(template.bodyText) },
                ]} missingLabel={count => t('caseUi.missing', { count })}/> : <>
          <Input label={i18n.t("emailUi.template.subject")} aria-label={i18n.t("emailUi.template.subject")} disabled={saving || attempt !== null} value={subject} maxLength={160} onChange={event => { setSubject(event.target.value); setMessage(null); }}/>
          <p className="ui-muted">{i18n.t("emailUi.template.subjectLimit")}</p>
          <label className="ui-field"><span>{i18n.t("emailUi.template.body")}</span><TextArea aria-label={i18n.t("emailUi.template.body")} disabled={saving || attempt !== null} value={bodyText} maxLength={4000} onChange={event => { setBodyText(event.target.value); setMessage(null); }}/></label>
          <p className="ui-muted">{i18n.t("emailUi.template.bodyHint")}</p>
          <div className="ui-actions">
            <Button disabled={saving || attempt !== null} onClick={() => { setEditing(false); setSubject(template.subject); setBodyText(template.bodyText); setMessage(null); }}>{t('ui.cancel')}</Button>
            <ConfirmButton confirmation={i18n.t("emailUi.template.restore")} disabled={saving || attempt !== null} onClick={() => { setSubject(template.defaultSubject); setBodyText(template.defaultBodyText); setMessage(copy("emailUi.template.restored")); }}>{i18n.t("emailUi.template.restore")}</ConfirmButton>
            <Button variant="primary" disabled={saving || (!attempt && (!subject.trim() || !bodyText.trim()))} onClick={() => void save()}>{saving ? i18n.t("emailUi.saving") : attempt ? i18n.t("emailUi.template.retry") : i18n.t("emailUi.template.save")}</Button>
          </div>
        </>}
        {template.updatedAt && <p className="ui-muted">{i18n.t("emailUi.updatedAt")}{formatHkDateTime(template.updatedAt)}</p>}
        {message && <Notice><CopyText value={message} /></Notice>}
      </Card>
      <Card title={i18n.t("emailUi.template.preview")} aria-label={i18n.t("emailUi.template.preview")}>
        <p className="ui-muted">{i18n.t("emailUi.template.previewHint")}</p>
        <div className="ui-inset ui-stack">
          <p className="ui-muted">{i18n.t("emailUi.template.subjectLabel")}</p><strong>{subject.trim() || i18n.t("emailUi.template.noSubject")}</strong>
          <p className="ui-preserve-lines">{bodyText.trim() || i18n.t("emailUi.template.noBody")}</p>
          {/* The real email's fixed lines are Chinese whatever the admin's UI language, so the preview shows them as sent. */}
          <p>{i18n.t(`${preview}.fixedLine`, { lng: 'zh-TW' })}</p>
          {selected.kind !== 'password_changed' ? <div className="ui-row"><Tag tone="primary">{i18n.t(`${preview}.button`, { lng: 'zh-TW' })}</Tag></div> : null}
        </div>
      </Card>
      <SystemData><p>{t('adminUi.recordVersion')}: {template.recordVersion}</p><p>{template.templateKind}</p></SystemData>
    </> : null}
  </Page>;
}
function templatePath(definition: TemplateDefinition): `/${string}` {
    return `/api/v1/email/templates/${definition.slug}`;
}
function loadFailureState(error: unknown): LoadState {
    if (error instanceof ApiClientError && error.code === 'FORBIDDEN')
        return 'denied';
    if (error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE')
        return 'unavailable';
    // A template whose route the backend has not shipped yet is "not ready", not a failure.
    if (error instanceof ApiClientError && (error.status === 404 || error.code === 'NOT_FOUND'))
        return 'notReady';
    return 'error';
}
function decodeEmailTemplate(value: unknown, expectedKind: TemplateKind): EmailTemplateDto {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        throw new TypeError('Invalid email template response.');
    const row = value as Record<string, unknown>;
    if (row.template_kind !== expectedKind || typeof row.template_name !== 'string' || typeof row.subject !== 'string' || typeof row.body_text !== 'string' || typeof row.customized !== 'boolean' || (row.record_version !== null && (!Number.isSafeInteger(row.record_version) || Number(row.record_version) < 1)) || (row.updated_at !== null && typeof row.updated_at !== 'string') || typeof row.default_subject !== 'string' || typeof row.default_body_text !== 'string')
        throw new TypeError('Invalid email template response.');
    return { templateKind: expectedKind, templateName: row.template_name, subject: row.subject, bodyText: row.body_text, customized: row.customized, recordVersion: row.record_version as number | null, updatedAt: row.updated_at as string | null, defaultSubject: row.default_subject, defaultBodyText: row.default_body_text };
}
function decodeMutationReceipt(value: unknown): {
    readonly templateKind: string;
} {
    if (typeof value !== 'object' || value === null || Array.isArray(value) || typeof (value as Record<string, unknown>).template_kind !== 'string')
        throw new TypeError('Invalid email template receipt.');
    return { templateKind: (value as Record<string, unknown>).template_kind as string };
}

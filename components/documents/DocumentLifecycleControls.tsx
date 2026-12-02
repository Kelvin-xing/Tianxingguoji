"use client";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { Button, FieldInput, FieldSelect, Notice } from "@/components/ui/standard";
import { useRef, useState } from 'react';
import { classifyDocumentFailure, getCaseDocument, getDocumentVersionHistory, mutateDocumentLifecycle, type DocumentListItem, type DocumentVersionHistory, type DocumentLifecycleAction } from '@/modules/documents/client';
import { formatDocumentDate, versionStateLabel } from './document-ui';
export function DocumentLifecycleControls({ caseId, document, onAuthoritativeChange }: {
    readonly caseId: string;
    readonly document: DocumentListItem;
    readonly onAuthoritativeChange: (document: DocumentListItem) => void;
}) {
  useTranslation();
    const [history, setHistory] = useState<DocumentVersionHistory | null>(null), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
    const [selected, setSelected] = useState(''), [confirmed, setConfirmed] = useState(false);
    const locked = useRef(false);
    const attempt = useRef<{
        action: DocumentLifecycleAction;
        version: number;
        target: string | null;
        key: string;
    } | null>(null);
    async function refresh() {
        const [next, detail] = await Promise.all([getDocumentVersionHistory(caseId, document.id), getCaseDocument(caseId, document.id)]);
        setHistory(next);
        onAuthoritativeChange(detail.document);
        setSelected('');
        setConfirmed(false);
    }
    async function load() {
        if (locked.current)
            return;
        locked.current = true;
        setBusy(true);
        setNotice('');
        try {
            await refresh();
            attempt.current = null;
        }
        catch (error) {
            setHistory(null);
            setNotice(failureMessage(error));
        }
        finally {
            locked.current = false;
            setBusy(false);
        }
    }
    async function submit(action: DocumentLifecycleAction) {
        if (locked.current || !confirmed || !history)
            return;
        const target = action === 'delete' ? null : selected;
        if (action !== 'delete' && !target)
            return;
        locked.current = true;
        setBusy(true);
        setNotice('');
        if (!attempt.current || attempt.current.action !== action || attempt.current.version !== history.record_version || attempt.current.target !== target)
            attempt.current = { action, version: history.record_version, target, key: crypto.randomUUID() };
        const command = attempt.current;
        try {
            await mutateDocumentLifecycle(caseId, document.id, command.action, command.version, command.target, command.key);
            await refresh();
            attempt.current = null;
            setNotice(`docUi.lifecycle.${action}`);
        }
        catch (error) {
            const failure = classifyDocumentFailure(error);
            if (['not_found', 'forbidden', 'unauthenticated'].includes(failure))
                setHistory(null);
            setNotice(failureMessage(error));
        }
        finally {
            locked.current = false;
            setBusy(false);
        }
    }
    const options = history?.versions.filter(v => v.selectable && (history.lifecycle_state === 'pending_delete' || !v.active)) ?? [];
    return <div className="ui-history ui-stack" aria-busy={busy}>
    <Button type="button" variant="weak" disabled={busy} onClick={() => void load()}>{i18n.t(busy ? 'docUi.processing' : 'docUi.lifecycle.manage')}</Button>
    {history ? <div className="space-y-3">
      <p className="text-sm">{history.legal_hold ? i18n.t('docUi.lifecycle.legalHold') : history.lifecycle_state === 'pending_delete' ? i18n.t('docUi.lifecycle.disabled', { deadline: history.restore_deadline ? formatDocumentDate(history.restore_deadline) : i18n.t('docUi.lifecycle.notRestorable') }) : i18n.t('docUi.lifecycle.rollbackHint')}</p>
      {history.versions.length === 0 ? <p className="text-sm">{i18n.t("docUi.lifecycle.noVersions")}</p> : <ul className="text-sm space-y-1">{history.versions.map((version, index) => <li key={version.id}>{i18n.t('docUi.lifecycle.version', { number: history.versions.length - index })} · {formatDocumentDate(version.created_at)} · {versionStateLabel(version.state)}{version.active ? i18n.t('docUi.lifecycle.activeSuffix') : ''}{!version.selectable ? i18n.t('docUi.lifecycle.unselectableSuffix') : ''}</li>)}</ul>}
      {(history.can_restore || history.can_rollback) ? <label className="ui-field">{i18n.t("docUi.lifecycle.chooseVersion")}<FieldSelect aria-label={i18n.t("docUi.lifecycle.chooseVersion")} value={selected} disabled={busy} onChange={e => { setSelected(e.target.value); setConfirmed(false); attempt.current = null; }}><option value="">{i18n.t("docUi.choose")}</option>{options.map(version => <option key={version.id} value={version.id}>{i18n.t('docUi.lifecycle.version', { number: history.versions.length - history.versions.findIndex(v => v.id === version.id) })} · {formatDocumentDate(version.created_at)}</option>)}</FieldSelect></label> : null}
      {(history.can_delete || history.can_restore || history.can_rollback) ? <>
        <label className="flex items-start gap-2 text-sm"><FieldInput type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)}/>{i18n.t("docUi.lifecycle.confirm")}</label>
        <div className="flex flex-wrap gap-2">
          {history.can_delete ? <Button type="button" variant="weak" disabled={busy || !confirmed} onClick={() => void submit('delete')}>{i18n.t('docUi.lifecycle.deleteButton')}</Button> : null}
          {history.can_restore ? <Button type="button" variant="secondary" disabled={busy || !confirmed || !selected} onClick={() => void submit('restore')}>{i18n.t('docUi.lifecycle.restoreButton')}</Button> : null}
          {history.can_rollback ? <Button type="button" variant="secondary" disabled={busy || !confirmed || !selected} onClick={() => void submit('rollback')}>{i18n.t('docUi.lifecycle.rollbackButton')}</Button> : null}
        </div>
      </> : <p className="text-sm">{i18n.t("docUi.lifecycle.noActions")}</p>}
    </div> : null}
    {notice ? <Notice>{i18n.t(notice)}</Notice> : null}
  </div>;
}
function failureMessage(error: unknown) {
    const failure = classifyDocumentFailure(error);
    if (['not_found', 'forbidden', 'unauthenticated'].includes(failure))
        return 'docUi.lifecycle.denied';
    if (failure === 'stale' || failure === 'conflict')
        return 'docUi.lifecycle.conflict';
    return 'docUi.lifecycle.unavailable';
}

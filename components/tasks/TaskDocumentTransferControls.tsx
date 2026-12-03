"use client";
import { Button, FieldInput, Confirm, Notice } from "@/components/ui/standard";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { abandonTaskDocumentVersion, createTaskDocumentVersion, digestDocumentUploadFile, fetchDocumentBytes, getTaskFileLinks, issueTaskDocumentDownloadIntent, issueTaskDocumentUploadIntent, putDocumentBytes, validateDocumentUploadFile, DOCUMENT_UPLOAD_CONTENT_TYPES, type TaskFileLink } from "@/modules/documents/client";
import { TaskIdempotencyAttempt } from "@/modules/tasks/client";
type TransferNotice = 'uploaded' | 'rejected' | 'scanPending' | 'abandoned' | 'downloaded' | 'failed' | 'invalid';
export function TaskDocumentTransferControls({ taskId, link, onRefresh }: {
    taskId: string;
    link: TaskFileLink;
    onRefresh: () => Promise<void>;
}) {
    const { t } = useTranslation();
    const [file, setFile] = useState<File | null>(null), [pending, setPending] = useState(false), [notice, setNotice] = useState<TransferNotice | null>(null);
    const [abandonConfirm, setAbandonConfirm] = useState(false);
    const busy = useRef(false), alive = useRef(true), attempt = useRef(new TaskIdempotencyAttempt());
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    async function current() { const data = await getTaskFileLinks(taskId); const current = data.links.find(row => row.document_id === link.document_id); if (!current)
        throw new Error('File access ended'); return current; }
    async function act(operation: 'upload' | 'download' | 'abandon') {
        if (busy.current)
            return;
        busy.current = true;
        setPending(true);
        setNotice(null);
        try {
            const fresh = await current();
            if (operation === 'upload') {
                if (!file || !fresh.allowed_actions.includes('document.upload'))
                    throw new Error('Upload unavailable');
                const digest = await digestDocumentUploadFile(file);
                const input = { checksum_sha256: digest.checksum_sha256, size_bytes: digest.size_bytes, content_type: digest.content_type,
                    expected_document_record_version: fresh.document_record_version };
                const version = fresh.pending_upload ?? await createTaskDocumentVersion(taskId, link.document_id, input, attempt.current.keyFor(JSON.stringify({ taskId, documentId: link.document_id, ...input })));
                const intent = await issueTaskDocumentUploadIntent(taskId, link.document_id, version.id, version.record_version, digest);
                await putDocumentBytes(intent, file);
                attempt.current.complete();
                const started = Date.now();
                while (alive.current) {
                    const updated = await current();
                    await onRefresh();
                    if (updated.latest_version_state === 'available') {
                        setNotice('uploaded');
                        break;
                    }
                    if (['rejected', 'scan_failed'].includes(updated.latest_version_state ?? '')) {
                        setNotice('rejected');
                        break;
                    }
                    if (Date.now() - started >= 90000) {
                        setNotice('scanPending');
                        break;
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            }
            else if (operation === 'abandon') {
                if (!fresh.pending_upload || !fresh.allowed_actions.includes('document.upload'))
                    throw new Error('No pending upload');
                const input = { expected_document_record_version: fresh.document_record_version, expected_version_record_version: fresh.pending_upload.record_version };
                await abandonTaskDocumentVersion(taskId, link.document_id, fresh.pending_upload.id, input, attempt.current.keyFor(JSON.stringify({ operation, taskId, documentId: link.document_id, ...input })));
                attempt.current.complete();
                setNotice('abandoned');
            }
            else {
                if (!fresh.allowed_actions.includes('document.download'))
                    throw new Error('Download unavailable');
                const intent = await issueTaskDocumentDownloadIntent(taskId, link.document_id), blob = await fetchDocumentBytes(intent);
                const url = URL.createObjectURL(blob);
                try {
                    const anchor = document.createElement('a');
                    anchor.href = url;
                    anchor.download = intent.download_name;
                    anchor.hidden = true;
                    document.body.append(anchor);
                    anchor.click();
                    anchor.remove();
                }
                finally {
                    URL.revokeObjectURL(url);
                }
                setNotice('downloaded');
            }
            if (alive.current)
                await onRefresh();
        }
        catch {
            if (alive.current) {
                setNotice('failed');
                await onRefresh().catch(() => undefined);
            }
        }
        finally {
            busy.current = false;
            if (alive.current)
                setPending(false);
        }
    }
    // Check type and size on selection, so a wrong file is refused before any hashing or request.
    function selectFile(event: ChangeEvent<HTMLInputElement>) {
        attempt.current.rotate();
        const next = event.target.files?.[0] ?? null;
        if (next !== null) {
            try { validateDocumentUploadFile(next); }
            catch { event.target.value = ''; setFile(null); setNotice('invalid'); return; }
        }
        setFile(next);
        setNotice(null);
    }
    const canUpload = link.allowed_actions.includes('document.upload'), canDownload = link.allowed_actions.includes('document.download');
    return <div className="ui-stack" aria-busy={pending}>
    {canUpload ? <>
      <label className="ui-field"><span>{t('taskUi.transfer.uploadLabel', { name: link.display_name })}</span><FieldInput type="file" accept={DOCUMENT_UPLOAD_CONTENT_TYPES.join(",")} disabled={pending} onChange={selectFile}/></label>
      <p className="ui-muted">{t('taskUi.transfer.uploadHint')}</p>
    </> : null}
    {canUpload || canDownload ? <div className="ui-actions">
      {canUpload ? <Button type="button" variant="secondary" disabled={pending || !file} onClick={() => void act('upload')}>{t(pending ? 'taskUi.transfer.processing' : 'taskUi.transfer.upload')}</Button> : null}
      {canUpload && link.pending_upload ? <Button type="button" variant="secondary" disabled={pending} onClick={() => setAbandonConfirm(true)}>{t('taskUi.transfer.abandon')}</Button> : null}
      {canDownload ? <Button type="button" variant="secondary" disabled={pending} onClick={() => void act('download')}>{t('taskUi.transfer.download')}</Button> : null}
    </div> : null}
    {abandonConfirm && <Confirm title={t('taskUi.transfer.abandon')} onCancel={() => setAbandonConfirm(false)} onConfirm={() => { setAbandonConfirm(false); void act('abandon'); }}><p>{link.display_name}</p></Confirm>}
    {notice ? <Notice warning={notice === 'rejected' || notice === 'failed' || notice === 'invalid'}>{t(`taskUi.transfer.notice.${notice}`)}</Notice> : null}
  </div>;
}

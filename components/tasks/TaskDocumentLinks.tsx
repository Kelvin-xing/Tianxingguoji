"use client";
import { Button, FieldSelect, TextArea, FieldInput, ConfirmForm, Card, EditableCard, Confirm, Notice } from "@/components/ui/standard";
import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { getTaskFileLinks, setTaskFileLink, classifyDocumentFailure, type TaskFileLinks, type TaskFileAction } from "@/modules/documents/client";
import { TaskDocumentTransferControls } from "./TaskDocumentTransferControls";
import { TaskIdempotencyAttempt } from "@/modules/tasks/client";
export function TaskDocumentLinks({ taskId, taskVersion, kind }: {
    taskId: string;
    taskVersion: number;
    kind: string;
}) {
    const { t } = useTranslation();
    const [data, setData] = useState<TaskFileLinks | null>(null), [notice, setNotice] = useState<"loadFailed" | "updated" | "updateUnknown" | null>(null);
    const [hidden, setHidden] = useState(false);
    const [revokeConfirm, setRevokeConfirm] = useState(false);
    const [documentId, setDocumentId] = useState(''), [upload, setUpload] = useState(false), [download, setDownload] = useState(false);
    const [reason, setReason] = useState(''), [confirmed, setConfirmed] = useState(false), [pending, setPending] = useState(false);
    const attempt = useRef(new TaskIdempotencyAttempt()), busy = useRef(false);
    useEffect(() => {
        const controller = new AbortController();
        getTaskFileLinks(taskId, controller.signal).then(value => {
            setData(value);
            setNotice(null);
        }).catch(error => { if (!controller.signal.aborted) {
            setData(null);
            if (classifyDocumentFailure(error) === 'forbidden') {
                setHidden(true);
            }
            else
                setNotice('loadFailed');
        } });
        return () => controller.abort();
    }, [taskId, taskVersion]);
    async function submit(event: {
        preventDefault(): void;
    }, revoke = false, selected = documentId) {
        event.preventDefault();
        if (busy.current || !data || !confirmed || !reason.trim() || !selected)
            return;
        busy.current = true;
        setPending(true);
        setNotice(null);
        const allowed: TaskFileAction[] = revoke ? [] : ['document.read', ...(upload ? ['document.upload' as const] : []), ...(download ? ['document.download' as const] : [])];
        const input = { document_id: selected, expected_record_version: data.links.find(link => link.document_id === selected)?.record_version ?? 0,
            allowed_actions: allowed, reason: reason.trim() };
        try {
            await setTaskFileLink(taskId, input, attempt.current.keyFor(JSON.stringify({ taskId, ...input })));
            setData(await getTaskFileLinks(taskId));
            attempt.current.complete();
            setConfirmed(false);
            setReason('');
            setNotice('updated');
        }
        catch {
            setNotice('updateUnknown');
        }
        finally {
            busy.current = false;
            setPending(false);
        }
    }
    if (hidden)
        return null;
    return <Card title={t("taskUi.docs.title")}>
    {notice ? <Notice warning={notice !== 'updated'}>{t(`taskUi.docs.${notice}`)}</Notice> : null}
    {!data && !notice ? <p role="status" className="ui-muted">{t("taskUi.docs.loading")}</p> : null}
    {data?.links.filter(link => link.allowed_actions.includes('document.read')).map(link => <div key={link.id} className="ui-inset ui-stack">
      <strong className="break-words">{link.display_name}</strong>
      <p className="ui-muted">{t(link.available_version ? "taskUi.docs.available" : "taskUi.docs.noVersion")}</p>
      <TaskDocumentTransferControls taskId={taskId} link={link} onRefresh={async () => { setData(await getTaskFileLinks(taskId)); }}/>
    </div>)}
    {data && !data.links.some(link => link.allowed_actions.includes('document.read')) ? <p className="ui-muted">{t("taskUi.docs.none")}</p> : null}
    {data?.can_manage ? <EditableCard title={t("taskUi.docs.manage")}><ConfirmForm confirmation={<p>{t("taskUi.docs.saveConfirmation", { name: data.document_options.find(option => option.id === documentId)?.display_name ?? data.links.find(link => link.document_id === documentId)?.display_name })}</p>} className="ui-stack" onSubmit={event => void submit(event)} aria-busy={pending}>
      <label className="ui-field"><span>{t("taskUi.docs.document")}</span><FieldSelect id={`task-file-choice-${taskId}`} value={documentId} disabled={pending} required onChange={event => {
                const id = event.target.value, link = data.links.find(item => item.document_id === id);
                setDocumentId(id);
                setConfirmed(false);
                setUpload(link?.configured_actions?.includes('document.upload') ?? false);
                setDownload(link?.configured_actions?.includes('document.download') ?? false);
            }}><option value="">{t("taskUi.docs.chooseDocument")}</option>{(data.can_grant ? data.document_options : data.links.filter(link => link.configured_actions?.length).map(link => ({ id: link.document_id, display_name: link.display_name }))).map(option => <option key={option.id} value={option.id}>{option.display_name}</option>)}</FieldSelect></label>
      {data.can_grant ? <div className="ui-stack"><p className="ui-muted">{t("taskUi.docs.grantHint")}</p>
        <label className="flex items-center gap-3"><FieldInput type="checkbox" checked={upload} disabled={pending} onChange={e => { setUpload(e.target.checked); setConfirmed(false); }}/><span>{t("taskUi.docs.allowUpload")}</span></label>
        {kind !== 'interview_support' ? <label className="flex items-center gap-3"><FieldInput type="checkbox" checked={download} disabled={pending} onChange={e => { setDownload(e.target.checked); setConfirmed(false); }}/><span>{t("taskUi.docs.allowDownload")}</span></label> : null}
      </div> : null}
      <label className="ui-field"><span>{t("taskUi.docs.reason")}</span><TextArea required maxLength={4000} disabled={pending} value={reason} onChange={e => { setReason(e.target.value); setConfirmed(false); }}/></label>
      <label className="flex items-center gap-3"><FieldInput type="checkbox" checked={confirmed} disabled={pending} onChange={e => setConfirmed(e.target.checked)}/><span>{t("taskUi.docs.confirm")}</span></label>
      <div className="ui-actions">{data.can_grant ? <Button variant="secondary" disabled={pending || !confirmed || !documentId || !reason.trim()}>{t("taskUi.docs.save")}</Button> : null}
      <Button type="button" variant="secondary" disabled={pending || !confirmed || !reason.trim() || !data.links.some(link => link.document_id === documentId && link.configured_actions?.length)} onClick={() => setRevokeConfirm(true)}>{t("taskUi.docs.revoke")}</Button></div>
    </ConfirmForm></EditableCard> : null}
    {revokeConfirm && <Confirm title={t("taskUi.docs.revoke")} onCancel={() => setRevokeConfirm(false)} onConfirm={() => { setRevokeConfirm(false); void submit({ preventDefault() { } }, true); }}><p>{data?.links.find(link => link.document_id === documentId)?.display_name}</p></Confirm>}
  </Card>;
}

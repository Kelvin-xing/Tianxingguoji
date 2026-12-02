"use client";
import { Button, TextArea, FieldInput, EditableCard, ConfirmForm, Notice } from "@/components/ui/standard";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { TaskIdempotencyAttempt, classifyTaskFailure, getTask, revokeCompletedAssignment, type TaskDetailResult, type CaseWorkspaceTask } from "@/modules/tasks/client";
export function TaskAssignmentRevocationControl({ task, onUpdate }: {
    readonly task: CaseWorkspaceTask;
    readonly onUpdate: (result: TaskDetailResult) => void;
}) {
    const { t } = useTranslation();
    const attempt = useRef<TaskIdempotencyAttempt | null>(null);
    if (attempt.current === null)
        attempt.current = new TaskIdempotencyAttempt();
    const submitting = useRef(false);
    const [reason, setReason] = useState("");
    const [confirmed, setConfirmed] = useState(false);
    const [pending, setPending] = useState(false);
    const [notice, setNotice] = useState<"denied" | "conflict" | "unavailable" | null>(null);
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting.current || !confirmed || !reason.trim() || !task.current_assignment)
            return;
        submitting.current = true;
        setPending(true);
        setNotice(null);
        const input = { assignment_id: task.current_assignment.id, expected_record_version: task.record_version, reason: reason.trim() };
        const key = attempt.current!.keyFor(JSON.stringify({ task_id: task.id, ...input }));
        try {
            await revokeCompletedAssignment(task.id, input, key);
            const current = await getTask(task.id);
            attempt.current!.complete();
            onUpdate(current);
        }
        catch (error) {
            const failure = classifyTaskFailure(error);
            if (failure === "stale" || failure === "conflict") {
                try {
                    const current = await getTask(task.id);
                    attempt.current!.complete();
                    onUpdate(current);
                }
                catch { /* Keep the current result and allow a safe retry. */ }
            }
            setNotice(failure === "forbidden" || failure === "not_found" ? "denied"
                : failure === "stale" || failure === "conflict" ? "conflict" : "unavailable");
        }
        finally {
            submitting.current = false;
            setPending(false);
        }
    }
    return <EditableCard title={t("taskUi.revoke.title")}>
    <ConfirmForm confirmation={<p>{t("taskUi.revoke.confirmation", { title: task.title })}</p>} onSubmit={submit} className="ui-stack" aria-busy={pending}>
      <p className="ui-muted">{t("taskUi.revoke.detail")}</p>
      <label className="ui-field"><span>{t("taskUi.revoke.reason")} *</span>
        <TextArea value={reason} required maxLength={4000} disabled={pending} onChange={(event) => {
            setReason(event.target.value);
            setConfirmed(false);
            setNotice(null);
            attempt.current!.rotate();
        }}/></label>
      <label className="flex items-center gap-3"><FieldInput type="checkbox" checked={confirmed} disabled={pending} onChange={(event) => { setConfirmed(event.target.checked); attempt.current!.rotate(); }}/>
        <span>{t("taskUi.revoke.confirm")}</span></label>
      {notice ? <Notice warning>{t(`taskUi.revoke.${notice}`)}</Notice> : null}
      <Button variant="secondary" type="submit" disabled={pending || !confirmed || !reason.trim()}>
        {t(pending ? "taskUi.revoke.submitting" : "taskUi.revoke.submit")}</Button>
    </ConfirmForm>
  </EditableCard>;
}

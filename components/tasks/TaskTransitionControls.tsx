"use client";
import { Button, FieldSelect, TextArea, FieldInput, EditableCard, ConfirmForm, Notice as NoticeBar } from "@/components/ui/standard";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";
import { Icon } from "@/components/workspace/Icon";
import {
  TaskIdempotencyAttempt,
  classifyTaskFailure,
  getTask,
  getTaskAssigneeOptions,
  transitionTask,
  transitionTaskFingerprint,
  type AssignedTask,
  type CaseWorkspaceTask,
  type TaskAssignee,
  type TaskDetailResult,
} from "@/modules/tasks/client";
import type { TaskState } from "@/modules/tasks/public";
import { taskAssigneeRoleLabel, transitionLabel } from "./task-ui";

type TaskItem = CaseWorkspaceTask | AssignedTask;
type Notice = "validation" | "stale" | "conflict" | "denied" | "unavailable" | null;
type AuthoritativeOutcome = "success" | "stale";

export function TaskTransitionControls({
  task,
  caseId,
  onAuthoritativeChange,
  onAssignmentEnded,
}: {
  readonly task: TaskItem;
  readonly caseId?: string;
  readonly onAuthoritativeChange: (result: TaskDetailResult, outcome: AuthoritativeOutcome) => void;
  readonly onAssignmentEnded: () => void;
}) {
  const { t } = useTranslation();
  const submitting = useRef(false);
  const attempt = useRef<TaskIdempotencyAttempt | null>(null);
  const actionSelect = useRef<HTMLSelectElement | null>(null);
  if (attempt.current === null) attempt.current = new TaskIdempotencyAttempt();

  const [selectedTo, setSelectedTo] = useState<TaskState | "">("");
  const [reason, setReason] = useState("");
  const [nextAssigneeId, setNextAssigneeId] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [assignees, setAssignees] = useState<readonly TaskAssignee[]>([]);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const selected = task.available_transitions.find((transition) => transition.to === selectedTo) ?? null;
  const noteMissing = selected?.to === "completed" && reason.trim() === "";

  useEffect(() => {
    if (!selected?.requires_assignee || !caseId) {
      queueMicrotask(() => {
        setAssignees([]);
        setOptionsLoading(false);
      });
      return;
    }
    const controller = new AbortController();
    queueMicrotask(() => setOptionsLoading(true));
    getTaskAssigneeOptions(caseId, controller.signal)
      .then((result) => setAssignees(result.assignees))
      .catch(() => {
        setAssignees([]);
        setNotice("unavailable");
      })
      .finally(() => setOptionsLoading(false));
    return () => controller.abort();
  }, [caseId, selected?.requires_assignee]);

  function commandChanged() {
    attempt.current!.rotate();
    setNotice(null);
    setConfirmed(false);
  }

  function resetForm(nextNotice: Notice) {
    setSelectedTo("");
    setReason("");
    setNextAssigneeId("");
    setConfirmed(false);
    setNotice(nextNotice);
    queueMicrotask(() => actionSelect.current?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || pending || selected === null) return;
    if (!confirmed || (selected.requires_reason && reason.trim() === "") || (selected.requires_assignee && nextAssigneeId === "")) {
      setNotice("validation");
      return;
    }
    const input = {
      to: selected.to,
      expected_record_version: task.record_version,
      reason: reason.trim(),
      next_assignee_user_id: selected.requires_assignee ? nextAssigneeId : null,
    } as const;
    submitting.current = true;
    setPending(true);
    setNotice(null);
    try {
      const receipt = await transitionTask(
        task.id,
        input,
        attempt.current!.keyFor(transitionTaskFingerprint(task.id, input)),
      );
      let authoritative: TaskDetailResult;
      try {
        authoritative = await getTask(task.id);
      } catch (error) {
        const assignmentEnded = caseId === undefined &&
          (input.to === "completed" || input.to === "awaiting_reassignment") &&
          classifyTaskFailure(error) === "not_found";
        if (!assignmentEnded) throw error;
        attempt.current!.complete();
        resetForm(null);
        onAssignmentEnded();
        return;
      }
      if (authoritative.task.id !== receipt.id || authoritative.task.record_version !== receipt.record_version) {
        throw new TypeError("Task authority mismatch.");
      }
      attempt.current!.complete();
      resetForm(null);
      onAuthoritativeChange(authoritative, "success");
    } catch (error) {
      const failure = classifyTaskFailure(error);
      if (failure === "stale") {
        attempt.current!.rotate();
        try {
          const authoritative = await getTask(task.id);
          setNotice("stale");
          onAuthoritativeChange(authoritative, "stale");
        } catch {
          setNotice("unavailable");
        }
      } else {
        if (failure !== "unavailable") attempt.current!.rotate();
        setNotice(
          failure === "validation" ? "validation"
            : failure === "conflict" ? "conflict"
              : failure === "forbidden" || failure === "unauthenticated" || failure === "not_found" ? "denied"
                : "unavailable",
        );
      }
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <EditableCard title={t("taskUpdateUi.title")}>
      <ConfirmForm confirmation={<p>{task.title} · {selected ? transitionLabel(selected.to) : ""}</p>} onSubmit={submit} className="ui-stack" aria-busy={pending}>
        <p className="ui-muted">{t("taskUpdateUi.detail")}</p>
        <label className="ui-field" htmlFor={`task-transition-${task.id}`}>
          <span>{t("taskUpdateUi.action")}</span>
          <FieldSelect
            ref={actionSelect}
            id={`task-transition-${task.id}`}
            value={selectedTo}
            disabled={pending}
            required
            onChange={(event) => {
              commandChanged();
              setSelectedTo(event.target.value as TaskState | "");
              setReason("");
              setNextAssigneeId("");
            }}
          >
            <option value="">{t("taskUpdateUi.chooseAction")}</option>
            {task.available_transitions.map((transition) => <option value={transition.to} key={transition.to}>{transitionLabel(transition.to)}</option>)}
          </FieldSelect>
        </label>

        {selected?.requires_assignee ? (
          <label className="ui-field" htmlFor={`task-assignee-${task.id}`}>
            <span>{t("taskUpdateUi.assignee")}<span aria-hidden="true"> *</span></span>
            <FieldSelect
              id={`task-assignee-${task.id}`}
              value={nextAssigneeId}
              disabled={pending || optionsLoading}
              required
              onChange={(event) => { commandChanged(); setNextAssigneeId(event.target.value); }}
            >
              <option value="">{t(optionsLoading ? "taskUpdateUi.loadingAssignees" : "taskUpdateUi.chooseAssignee")}</option>
              {assignees.map((assignee) => <option value={assignee.id} key={assignee.id}>{assignee.label} · {taskAssigneeRoleLabel(assignee.role)}</option>)}
            </FieldSelect>
          </label>
        ) : null}

        {selected ? (
          <div className="ui-field">
            <label className="ui-field" htmlFor={`task-reason-${task.id}`}>
              <span>{t(selected.to === "completed" ? "manualTaskNote.label" : "taskUpdateUi.reason")}{selected.requires_reason ? <span aria-hidden="true"> *</span> : null}</span>
              <TextArea
                id={`task-reason-${task.id}`}
                value={reason}
                maxLength={4_000}
                rows={3}
                required={selected.requires_reason}
                disabled={pending}
                aria-describedby={noteMissing ? `task-reason-hint-${task.id}` : undefined}
                onChange={(event) => { commandChanged(); setReason(event.target.value); }}
              />
            </label>
            {noteMissing ? <small className="ui-muted" id={`task-reason-hint-${task.id}`}>{t("manualTaskNote.required")}</small> : null}
          </div>
        ) : null}

        {selected ? (
          <label className="flex items-center gap-3">
            <FieldInput type="checkbox" checked={confirmed} disabled={pending} onChange={(event) => { attempt.current!.rotate(); setNotice(null); setConfirmed(event.target.checked); }} />
            <span>{t("taskUpdateUi.confirm", { action: transitionLabel(selected.to) })}</span>
          </label>
        ) : null}

        <TransitionNotice notice={notice} />
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <Button type="button" variant="secondary" disabled={pending} onClick={() => { attempt.current!.complete(); resetForm(null); }}>{t("ui.cancel")}</Button>
          <Button type="submit" variant="primary" disabled={pending || selected === null || noteMissing} aria-busy={pending}>
            <Icon name={pending ? "clock" : "check"} size={15} />{t(pending ? "taskUpdateUi.submitting" : "taskUpdateUi.submit")}
          </Button>
        </div>
      </ConfirmForm>
    </EditableCard>
  );
}

function TransitionNotice({ notice }: { readonly notice: Notice }) {
  const { t } = useTranslation();
  return notice === null ? null : <NoticeBar warning>{t(`taskUpdateUi.${notice}`)}</NoticeBar>;
}

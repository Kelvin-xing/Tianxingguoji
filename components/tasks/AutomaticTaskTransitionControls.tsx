"use client";
import { Button, FieldSelect, TextArea, FieldInput, EditableCard, ConfirmForm, Notice as NoticeBar } from "@/components/ui/standard";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";

import { getTaskFileLinks,type TaskFileLink } from "@/modules/documents/client";
import { Icon } from "@/components/workspace/Icon";
import {
  TaskIdempotencyAttempt,
  automaticTaskTransitionFingerprint,
  classifyTaskFailure,
  completeApplicationTask,
  completeInterviewTask,
  getTask,
  getTaskAssigneeOptions,
  transitionAutomaticTask,
  type AssignedTask,
  type AutomaticTaskAction,
  type CaseWorkspaceTask,
  type CompleteApplicationTaskInput,
  type CompleteInterviewTaskInput,
  type TaskAssignee,
  type SubmissionChannel,
  type TaskDetailResult,
} from "@/modules/tasks/client";

import { taskAssigneeRoleLabel } from "./task-ui";

type TaskItem = CaseWorkspaceTask | AssignedTask;
type Notice = "validation" | "stale" | "conflict" | "denied" | "unavailable" | null;
export type AutomaticTaskOutcome = "updated" | "target_completed" | "target_pending" | "stale";

type ValidationDetail = "confirm" | "interview" | "noTarget" | "applicationRequired" | "applicationTime" | "reference";

const CHANNELS: readonly SubmissionChannel[] = ["school_portal", "email", "courier", "in_person", "other"];

export function AutomaticTaskTransitionControls({
  task,
  actorUserId,
  onAuthoritativeChange,
  onAssignmentEnded,
}: {
  readonly task: TaskItem;
  readonly actorUserId: string;
  readonly onAuthoritativeChange: (result: TaskDetailResult, outcome: AutomaticTaskOutcome) => void;
  readonly onAssignmentEnded: () => void;
}) {
  const { t } = useTranslation();
  const submitting = useRef(false);
  const attempt = useRef<TaskIdempotencyAttempt | null>(null);
  const actionSelect = useRef<HTMLSelectElement | null>(null);
  if (attempt.current === null) attempt.current = new TaskIdempotencyAttempt();

  const caseId = "case_id" in task ? task.case_id : null;
  const workflowActions=task.allowed_actions.filter((action):action is AutomaticTaskAction=>action!=="revoke_access");
  const selectableActions = workflowActions.filter((action) => action !== "reassign" || caseId !== null);
  const actionLabel = (action: AutomaticTaskAction) => t(action === "complete" && task.task_kind === "interview_support"
    ? "taskUi.auto.action.completeInterview" : `taskUi.auto.action.${action}`);
  const [selectedAction, setSelectedAction] = useState<AutomaticTaskAction | "">("");
  const [reason, setReason] = useState("");
  const [nextAssigneeId, setNextAssigneeId] = useState("");
  const [assignees, setAssignees] = useState<readonly TaskAssignee[]>([]);
  const [assigneesLoading, setAssigneesLoading] = useState(false);
  const [completedAt, setCompletedAt] = useState("");
  const [interviewMethod, setInterviewMethod] = useState("");
  const [coachingSummary, setCoachingSummary] = useState("");
  const [submittedAt, setSubmittedAt] = useState("");
  const [confirmedAt, setConfirmedAt] = useState("");
  const [submissionChannel, setSubmissionChannel] = useState<SubmissionChannel>("school_portal");
  const [checklistComplete, setChecklistComplete] = useState(false);
  const [officialReference, setOfficialReference] = useState("");
  const [noReferenceDeclared, setNoReferenceDeclared] = useState(false);
  const [evidenceReference, setEvidenceReference] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [validationDetail, setValidationDetail] = useState<ValidationDetail | null>(null);

  useEffect(() => {
    if (selectedAction !== "reassign" || caseId === null) {
      queueMicrotask(() => {
        setAssignees([]);
        setAssigneesLoading(false);
      });
      return;
    }
    const controller = new AbortController();
    queueMicrotask(() => setAssigneesLoading(true));
    getTaskAssigneeOptions(caseId, controller.signal)
      .then((result) => setAssignees(result.assignees))
      .catch(() => {
        setAssignees([]);
        setNotice("unavailable");
      })
      .finally(() => setAssigneesLoading(false));
    return () => controller.abort();
  }, [caseId, selectedAction]);

  function commandChanged() {
    attempt.current!.rotate();
    setNotice(null);
    setValidationDetail(null);
    setConfirmed(false);
  }

  function resetForm(nextNotice: Notice) {
    setSelectedAction("");
    setReason("");
    setNextAssigneeId("");
    setCompletedAt("");
    setInterviewMethod("");
    setCoachingSummary("");
    setSubmittedAt("");
    setConfirmedAt("");
    setSubmissionChannel("school_portal");
    setChecklistComplete(false);
    setOfficialReference("");
    setNoReferenceDeclared(false);
    setEvidenceReference("");
    setConfirmed(false);
    setNotice(nextNotice);
    setValidationDetail(null);
    queueMicrotask(() => actionSelect.current?.focus());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || pending || selectedAction === "") return;
    const commandConfirmed = new FormData(event.currentTarget).has("command_confirmed");
    if (!commandConfirmed) {
      setValidationDetail("confirm");
      setNotice("validation");
      return;
    }
    const completionInput = selectedAction === "complete" ? buildCompletionInput(event.currentTarget) : null;
    if ((["reject", "reassign", "cancel"] as const).includes(selectedAction as "reject" | "reassign" | "cancel") && reason.trim() === "" ||
        (selectedAction === "reassign" && nextAssigneeId === "") ||
        (selectedAction === "complete" && completionInput === null)) {
      setNotice("validation");
      return;
    }

    const input = completionInput ?? (selectedAction === "accept"
      ? { action: "accept", expected_record_version: task.record_version } as const
      : selectedAction === "reassign"
        ? { action: "reassign", expected_record_version: task.record_version, reason: reason.trim(), next_assignee_user_id: nextAssigneeId } as const
        : { action: selectedAction as "reject" | "cancel", expected_record_version: task.record_version, reason: reason.trim() } as const);
    submitting.current = true;
    setPending(true);
    setNotice(null);
    try {
      const key = attempt.current!.keyFor(automaticTaskTransitionFingerprint(task.id, input));
      if (input.action === "complete" && "submitted_at" in input.completion_record) {
        const receipt = await completeApplicationTask(task.id, task.school_target_id!, input as CompleteApplicationTaskInput, key);
        let authoritative: TaskDetailResult;
        try {
          authoritative = await getTask(task.id);
        } catch (error) {
          if (caseId !== null || classifyTaskFailure(error) !== "not_found") throw error;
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
        onAuthoritativeChange(
          authoritative,
          receipt.automation.target_transition === "pending" ? "target_pending" : "target_completed",
        );
        return;
      }
      const receipt = input.action === "complete"
        ? await completeInterviewTask(task.id, input as CompleteInterviewTaskInput, key)
        : await transitionAutomaticTask(task.id, input, key);
      let authoritative: TaskDetailResult;
      try {
        authoritative = await getTask(task.id);
      } catch (error) {
        const assignmentEnded = caseId === null && (input.action === "reject" || input.action === "complete") &&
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
      onAuthoritativeChange(authoritative, "updated");
    } catch (error) {
      const failure = classifyTaskFailure(error);
      if (failure === "stale") {
        attempt.current!.rotate();
        try {
          const authoritative = await getTask(task.id);
          resetForm("stale");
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

  function buildCompletionInput(form: HTMLFormElement): CompleteApplicationTaskInput | CompleteInterviewTaskInput | null {
    const formData = new FormData(form);
    if (task.task_kind === "interview_support") {
      const completed = localDateTimeToIso(String(formData.get("completed_at") ?? ""));
      const method = String(formData.get("interview_method") ?? "").trim();
      const summary = String(formData.get("coaching_summary") ?? "").trim();
      if (!completed || Date.parse(completed) > Date.now() || !method || !summary) {
        setValidationDetail("interview");
        return null;
      }
      return { action: "complete", expected_record_version: task.record_version,
        completion_record: { completed_at: completed, interview_method: method, coaching_summary: summary },
        evidence_reference: null };
    }
    const submittedValue = formData.get("submitted_at");
    const confirmedValue = formData.get("confirmed_at");
    const channelValue = formData.get("submission_channel");
    const referenceValue = formData.get("official_reference");
    const evidenceValue = formData.get("evidence_reference");
    if (task.task_kind !== "application_prepare_submit" || task.school_target_id === null) {
      setValidationDetail("noTarget");
      return null;
    }
    if (typeof submittedValue !== "string" || typeof confirmedValue !== "string" ||
        typeof channelValue !== "string" || !CHANNELS.includes(channelValue as SubmissionChannel) ||
        !formData.has("checklist_complete")) {
      setValidationDetail("applicationRequired");
      return null;
    }
    const submittedIso = localDateTimeToIso(submittedValue);
    const confirmedIso = localDateTimeToIso(confirmedValue);
    if (submittedIso === null || confirmedIso === null || Date.parse(submittedIso) > Date.now() || Date.parse(confirmedIso) > Date.now()) {
      setValidationDetail("applicationTime");
      return null;
    }
    const reference = typeof referenceValue === "string" ? referenceValue.trim() : "";
    const evidence = typeof evidenceValue === "string" ? evidenceValue.trim() : "";
    const noReference = formData.has("no_reference_declared");
    if ((!noReference && reference === "") || (noReference && (reference !== "" || !isUuid(evidence))) ||
        (evidence !== "" && !isUuid(evidence))) {
      setValidationDetail("reference");
      return null;
    }
    setValidationDetail(null);
    return {
      action: "complete",
      expected_record_version: task.record_version,
      completion_record: {
        submitted_at: submittedIso,
        submission_channel: channelValue as SubmissionChannel,
        submitter_user_id: actorUserId,
        checklist_snapshot: {
          all_required_items_complete: true,
          confirmed_at: confirmedIso,
        },
        official_submission_reference: noReference ? null : reference,
        no_reference_declared: noReference,
      },
      evidence_reference: evidence === "" ? null : evidence,
    };
  }

  if (selectableActions.length === 0) return null;

  return (
    <EditableCard title={t("taskUi.auto.title")}>
      <ConfirmForm confirmation={<p>{task.title} · {selectedAction ? actionLabel(selectedAction) : ""}</p>} onSubmit={submit} className="ui-stack" aria-busy={pending}>
        <p className="ui-muted">{t("taskUi.auto.detail")}</p>
        <label className="ui-field" htmlFor={`automatic-task-action-${task.id}`}>
          <span>{t("taskUpdateUi.action")}</span>
          <FieldSelect
            ref={actionSelect}
            id={`automatic-task-action-${task.id}`}
            value={selectedAction}
            disabled={pending}
            required
            onChange={(event) => {
              commandChanged();
              setSelectedAction(event.target.value as AutomaticTaskAction | "");
              setReason("");
              setNextAssigneeId("");
            }}
          >
            <option value="">{t("taskUpdateUi.chooseAction")}</option>
            {selectableActions.map((action) => <option value={action} key={action}>{actionLabel(action)}</option>)}
          </FieldSelect>
        </label>

        {selectedAction === "reject" || selectedAction === "cancel" || selectedAction === "reassign" ? (
          <label className="ui-field" htmlFor={`automatic-task-reason-${task.id}`}>
            <span>{t("taskUpdateUi.reason")}<span aria-hidden="true"> *</span></span>
            <TextArea
              id={`automatic-task-reason-${task.id}`}
              value={reason}
              maxLength={4_000}
              rows={3}
              required
              disabled={pending}
              onChange={(event) => { commandChanged(); setReason(event.target.value); }}
            />
          </label>
        ) : null}

        {selectedAction === "reassign" ? (
          <label className="ui-field" htmlFor={`automatic-task-assignee-${task.id}`}>
            <span>{t("taskUpdateUi.assignee")}<span aria-hidden="true"> *</span></span>
            <FieldSelect
              id={`automatic-task-assignee-${task.id}`}
              value={nextAssigneeId}
              disabled={pending || assigneesLoading}
              required
              onChange={(event) => { commandChanged(); setNextAssigneeId(event.target.value); }}
            >
              <option value="">{t(assigneesLoading ? "taskUpdateUi.loadingAssignees" : "taskUpdateUi.chooseAssignee")}</option>
              {assignees.map((assignee) => (
                <option value={assignee.id} key={assignee.id}>{assignee.label} · {taskAssigneeRoleLabel(assignee.role)}</option>
              ))}
            </FieldSelect>
          </label>
        ) : null}

        {selectedAction === "complete" && task.task_kind === "application_prepare_submit" ? (
          <ApplicationCompletionFields
            taskId={task.id}
            taskOnly={!("case_id" in task)}
            values={{ submittedAt, confirmedAt, submissionChannel, checklistComplete, officialReference, noReferenceDeclared, evidenceReference }}
            pending={pending}
            onChange={(field, value) => {
              commandChanged();
              if (field === "submittedAt") setSubmittedAt(value as string);
              else if (field === "confirmedAt") setConfirmedAt(value as string);
              else if (field === "submissionChannel") setSubmissionChannel(value as SubmissionChannel);
              else if (field === "checklistComplete") setChecklistComplete(value as boolean);
              else if (field === "officialReference") { setOfficialReference(value as string); if ((value as string).trim() !== "") setNoReferenceDeclared(false); }
              else if (field === "noReferenceDeclared") { setNoReferenceDeclared(value as boolean); if (value) setOfficialReference(""); }
              else setEvidenceReference(value as string);
            }}
          />
        ) : null}

        {selectedAction === "complete" && task.task_kind === "interview_support" ? (
          <fieldset className="ui-fieldset ui-inset ui-stack">
            <legend>{t("taskUi.auto.interview.legend")}</legend>
            <p className="ui-muted">{t("taskUi.auto.interview.detail")}</p>
            <label className="ui-field" htmlFor={`interview-completed-${task.id}`}>
              <span>{t("taskUi.auto.interview.completedAt")}</span>
              <FieldInput id={`interview-completed-${task.id}`} name="completed_at" type="datetime-local" required disabled={pending} value={completedAt}
                onChange={event => { commandChanged(); setCompletedAt(event.target.value); }} />
            </label>
            <label className="ui-field" htmlFor={`interview-method-${task.id}`}>
              <span>{t("taskUi.auto.interview.method")}</span>
              <FieldInput id={`interview-method-${task.id}`} name="interview_method" required disabled={pending} value={interviewMethod}
                onChange={event => { commandChanged(); setInterviewMethod(event.target.value); }} />
            </label>
            <label className="ui-field" htmlFor={`interview-summary-${task.id}`}>
              <span>{t("taskUi.auto.interview.summary")}</span>
              <TextArea id={`interview-summary-${task.id}`} name="coaching_summary" rows={4} required disabled={pending} value={coachingSummary}
                onChange={event => { commandChanged(); setCoachingSummary(event.target.value); }} />
            </label>
          </fieldset>
        ) : null}

        {selectedAction ? (
          <label className="flex items-center gap-3">
            <FieldInput name="command_confirmed" type="checkbox" checked={confirmed} disabled={pending} onChange={(event) => { attempt.current!.rotate(); setNotice(null); setConfirmed(event.target.checked); }} />
            <span>{t("taskUi.auto.confirm", { action: actionLabel(selectedAction) })}</span>
          </label>
        ) : null}

        <AutomaticTransitionNotice notice={notice} validationDetail={validationDetail} />
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
          <Button type="button" variant="secondary" disabled={pending} onClick={() => { attempt.current!.complete(); resetForm(null); }}>{t("taskUi.auto.reset")}</Button>
          <Button type="submit" variant="primary" disabled={pending || selectedAction === ""} aria-busy={pending}>
            <Icon name={pending ? "clock" : "check"} size={15} />{t(pending ? "taskUpdateUi.submitting" : "taskUpdateUi.submit")}
          </Button>
        </div>
      </ConfirmForm>
    </EditableCard>
  );
}

function ApplicationCompletionFields({ taskId, taskOnly, values, pending, onChange }: {
  readonly taskId: string;
  readonly taskOnly:boolean;
  readonly values: Readonly<{
    submittedAt: string; confirmedAt: string; submissionChannel: SubmissionChannel;
    checklistComplete: boolean; officialReference: string; noReferenceDeclared: boolean; evidenceReference: string;
  }>;
  readonly pending: boolean;
  readonly onChange: (field: keyof typeof values, value: string | boolean) => void;
}) {
  const { t } = useTranslation();
  const [files,setFiles]=useState<readonly TaskFileLink[]>([]);
  const [filesUnavailable,setFilesUnavailable]=useState(false);
  useEffect(()=>{
    if(!taskOnly)return;
    const controller=new AbortController();
    getTaskFileLinks(taskId,controller.signal).then(result=>{
      setFiles(result.links.filter(link=>link.available_version&&link.allowed_actions.includes("document.read")));setFilesUnavailable(false);
    }).catch(()=>{if(!controller.signal.aborted){setFiles([]);setFilesUnavailable(true);}});
    return()=>controller.abort();
  },[taskId,taskOnly]);
  return (
    <fieldset className="ui-fieldset ui-inset ui-stack">
      <legend>{t("taskUi.auto.application.legend")}</legend>
      <div className="ui-grid">
        <label className="ui-field" htmlFor={`task-submitted-at-${taskId}`}>
          <span>{t("taskUi.auto.application.submittedAt")}<span aria-hidden="true"> *</span></span>
          <FieldInput id={`task-submitted-at-${taskId}`} name="submitted_at" type="datetime-local" value={values.submittedAt} disabled={pending} required onInput={(event) => onChange("submittedAt", event.currentTarget.value)} onBlur={(event) => onChange("submittedAt", event.currentTarget.value)} onChange={(event) => onChange("submittedAt", event.target.value)} />
        </label>
        <label className="ui-field" htmlFor={`task-submission-channel-${taskId}`}>
          <span>{t("taskUi.auto.application.channel")}<span aria-hidden="true"> *</span></span>
          <FieldSelect id={`task-submission-channel-${taskId}`} name="submission_channel" value={values.submissionChannel} disabled={pending} required onChange={(event) => onChange("submissionChannel", event.target.value)}>
            {CHANNELS.map((channel) => <option value={channel} key={channel}>{t(`taskUi.auto.channel.${channel}`)}</option>)}
          </FieldSelect>
        </label>
      </div>
      <label className="flex items-center gap-3">
        <FieldInput name="checklist_complete" type="checkbox" checked={values.checklistComplete} disabled={pending} required onChange={(event) => onChange("checklistComplete", event.target.checked)} />
        <span>{t("taskUi.auto.application.checklist")}</span>
      </label>
      <label className="ui-field" htmlFor={`task-checklist-confirmed-at-${taskId}`}>
        <span>{t("taskUi.auto.application.confirmedAt")}<span aria-hidden="true"> *</span></span>
        <FieldInput id={`task-checklist-confirmed-at-${taskId}`} name="confirmed_at" type="datetime-local" value={values.confirmedAt} disabled={pending} required onInput={(event) => onChange("confirmedAt", event.currentTarget.value)} onBlur={(event) => onChange("confirmedAt", event.currentTarget.value)} onChange={(event) => onChange("confirmedAt", event.target.value)} />
      </label>
      <label className="ui-field" htmlFor={`task-official-reference-${taskId}`}>
        <span>{t("taskUi.auto.application.officialReference")}</span>
        <FieldInput id={`task-official-reference-${taskId}`} name="official_reference" type="text" value={values.officialReference} disabled={pending || values.noReferenceDeclared} onChange={(event) => onChange("officialReference", event.target.value)} />
      </label>
      <label className="flex items-center gap-3">
        <FieldInput name="no_reference_declared" type="checkbox" checked={values.noReferenceDeclared} disabled={pending} onChange={(event) => onChange("noReferenceDeclared", event.target.checked)} />
        <span>{t("taskUi.auto.application.noReference")}</span>
      </label>
      <div className="ui-field">
        <label className="ui-field" htmlFor={`task-evidence-reference-${taskId}`}>
          <span>{t(taskOnly ? "taskUi.auto.application.evidence" : "taskUi.auto.application.evidenceId")}{values.noReferenceDeclared ? <span aria-hidden="true"> *</span> : null}</span>
          {taskOnly?<FieldSelect id={`task-evidence-reference-${taskId}`} name="evidence_reference" value={values.evidenceReference} disabled={pending||filesUnavailable} required={values.noReferenceDeclared} aria-describedby={`task-evidence-hint-${taskId}`} onChange={event=>onChange("evidenceReference",event.target.value)}>
            <option value="">{t(filesUnavailable ? "taskUi.auto.application.evidenceUnavailable" : "taskUi.auto.application.chooseEvidence")}</option>
            {files.map(file=><option key={file.document_id} value={file.document_id}>{file.display_name}</option>)}
          </FieldSelect>:<FieldInput id={`task-evidence-reference-${taskId}`} name="evidence_reference" type="text" value={values.evidenceReference} disabled={pending} required={values.noReferenceDeclared} inputMode="text" autoComplete="off" aria-describedby={`task-evidence-hint-${taskId}`} onChange={(event) => onChange("evidenceReference", event.target.value)} />}
        </label>
        <small className="ui-muted" id={`task-evidence-hint-${taskId}`}>{t("taskUi.auto.application.evidenceHint")}</small>
      </div>
      <NoticeBar>{t("taskUi.auto.application.submitterNotice")}</NoticeBar>
    </fieldset>
  );
}

function AutomaticTransitionNotice({ notice, validationDetail }: { readonly notice: Notice; readonly validationDetail: ValidationDetail | null }) {
  const { t } = useTranslation();
  if (notice === null) return null;
  const key = notice === "validation" ? `taskUi.auto.validation.${validationDetail ?? "default"}` : `taskUpdateUi.${notice}`;
  return <NoticeBar warning>{t(key)}</NoticeBar>;
}

function localDateTimeToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(`${value}:00+08:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

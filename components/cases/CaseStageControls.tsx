"use client";
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { Card, TextArea, Button, DataList, CopyText } from "@/components/ui/standard";
import { CaseSystemDataEntry } from "./CaseSystemData";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/workspace/Icon";
import { useCaseWorkflowContext } from "@/components/cases/CaseWorkflowContext";
import { getWorkspaceAccessSnapshot } from "@/modules/access/client";
import { CaseWorkflowIdempotencyAttempt, classifyCaseRequestFailure, executeCaseWorkflowAction, getCase, type CaseWorkflowAction, type CaseWorkflowStatus, type CaseWorkspaceStage, } from "@/modules/cases/client";
interface CaseWorkflowControlsProps {
    readonly caseId: string;
    readonly initialStage: CaseWorkspaceStage;
    readonly initialWorkflowStatus: CaseWorkflowStatus;
    readonly initialRecordVersion: number;
    readonly initialAvailableWorkflowActions: readonly CaseWorkflowAction[];
}
type AccessState = "loading" | "manage" | "read_only" | "unavailable";
type Feedback = Readonly<{
    kind: "success" | "stale" | "validation" | "conflict" | "unavailable";
    message: Copy;
}> | null;
export function CaseWorkflowControls({ caseId, initialStage, initialWorkflowStatus, initialRecordVersion, initialAvailableWorkflowActions, }: CaseWorkflowControlsProps) {
  useTranslation();
    const { setAuthoritativeWorkflowStatus } = useCaseWorkflowContext();
    const headingRef = useRef<HTMLHeadingElement>(null);
    const submissionLocked = useRef(false);
    const attempt = useRef(new CaseWorkflowIdempotencyAttempt());
    const [accessState, setAccessState] = useState<AccessState>("loading");
    const [stage, setStage] = useState(initialStage);
    const [workflowStatus, setWorkflowStatus] = useState(initialWorkflowStatus);
    const [recordVersion, setRecordVersion] = useState(initialRecordVersion);
    const [availableActions, setAvailableActions] = useState(initialAvailableWorkflowActions);
    const [reason, setReason] = useState("");
    const [pauseEditorOpen, setPauseEditorOpen] = useState(false);
    const [pending, setPending] = useState(false);
    const [feedback, setFeedback] = useState<Feedback>(null);
    useEffect(() => {
        const controller = new AbortController();
        getWorkspaceAccessSnapshot(controller.signal)
            .then((access) => {
            setAccessState(access.capabilities.some((capability) => String(capability) === "cases.workflow.manage") ? "manage" : "read_only");
        })
            .catch(() => {
            if (!controller.signal.aborted)
                setAccessState("unavailable");
        });
        return () => controller.abort();
    }, []);
    async function submit(action: "pause" | "resume") {
        if (submissionLocked.current || accessState !== "manage")
            return;
        const normalizedReason = action === "pause" ? reason.trim() : null;
        if (action === "pause" && (!normalizedReason || normalizedReason.length > 1000)) {
            setFeedback({ kind: "validation", message: copy("caseUi.flow.reasonRequired") });
            return;
        }
        const command = {
            action,
            expected_record_version: recordVersion,
            reason: normalizedReason,
        } as const;
        submissionLocked.current = true;
        setPending(true);
        setFeedback(null);
        try {
            const receipt = await executeCaseWorkflowAction(caseId, command, attempt.current.keyFor(command));
            const authoritative = await getCase(caseId);
            if (receipt.id !== authoritative.id ||
                receipt.record_version !== authoritative.recordVersion) {
                throw new TypeError("Workflow receipt does not match authoritative Case.");
            }
            applyAuthoritative(authoritative);
            attempt.current.complete();
            setReason("");
            setPauseEditorOpen(false);
            setFeedback({
                kind: "success",
                message: copy(action === "pause" ? "caseUi.flow.paused" : "caseUi.flow.resumed"),
            });
            headingRef.current?.focus();
        }
        catch (error: unknown) {
            const failure = classifyCaseRequestFailure(error);
            if (failure === "stale") {
                try {
                    const authoritative = await getCase(caseId);
                    applyAuthoritative(authoritative);
                    attempt.current.complete();
                    setFeedback({ kind: "stale", message: copy("caseUi.flow.stale") });
                }
                catch {
                    setFeedback({ kind: "unavailable", message: copy("caseUi.flow.reloadFailed") });
                }
            }
            else if (failure === "validation") {
                setFeedback({ kind: "validation", message: copy("caseUi.flow.reasonInvalid") });
            }
            else if (failure === "conflict") {
                setFeedback({ kind: "conflict", message: copy("caseUi.flow.conflict") });
            }
            else {
                setFeedback({ kind: "unavailable", message: copy("caseUi.flow.unavailable") });
            }
        }
        finally {
            submissionLocked.current = false;
            setPending(false);
        }
    }
    function applyAuthoritative(authoritative: Awaited<ReturnType<typeof getCase>>) {
        setStage(authoritative.stage);
        setWorkflowStatus(authoritative.workflowStatus);
        setRecordVersion(authoritative.recordVersion);
        setAvailableActions(authoritative.availableWorkflowActions);
        setAuthoritativeWorkflowStatus(authoritative.workflowStatus);
    }
    const canPause = accessState === "manage" && availableActions.includes("pause");
    const canResume = accessState === "manage" && availableActions.includes("resume");
    const pauseReasonValid = reason.trim().length >= 1 && reason.trim().length <= 1000;
    return (<><Card className="ui-standard" aria-labelledby="case-workflow-command-title" aria-busy={pending}>
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div>
          <h3 ref={headingRef} id="case-workflow-command-title" className="ui-card-title" tabIndex={-1}>
            {i18n.t("caseUi.flow.title")}
          </h3>
          <p className="ui-muted">
            {stageLabel(stage)} · {workflowStatusLabel(workflowStatus)}
          </p>
        </div>
        <span className={`ui-tag ${workflowStatus === "paused" ? "warning" : "primary"}`}>
          {workflowStatusLabel(workflowStatus)}
        </span>
      </div>

      {accessState === "loading" ? (<div className="ui-notice mt-4"><Icon name="clock" size={15}/><span>{i18n.t("caseUi.flow.checking")}</span></div>) : null}
      {accessState === "unavailable" ? (<div className="ui-notice warning mt-4" role="alert"><Icon name="x" size={15}/><span>{i18n.t("caseUi.flow.unknown")}</span></div>) : null}
      {accessState === "read_only" ? (<div className="ui-notice mt-4"><Icon name="shield" size={15}/><span>{i18n.t("caseUi.flow.readOnly")}</span></div>) : null}

      {canPause ? (pauseEditorOpen ? (<form className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end" onSubmit={(event) => {
                event.preventDefault();
                if (pauseReasonValid)
                    void submit("pause");
            }}>
            <label className="block min-w-0 text-sm font-medium" htmlFor="case-workflow-pause-reason">
              {i18n.t("caseUi.flow.reason")}
              <TextArea id="case-workflow-pause-reason" className="mt-1 min-h-20 w-full min-w-0" value={reason} minLength={1} maxLength={1000} required disabled={pending} autoFocus onChange={(event) => {
                setReason(event.target.value);
                setFeedback(null);
            }}/>
            </label>
            <div className="flex gap-2">
              <Button type="button" className="" disabled={pending} onClick={() => {
                setPauseEditorOpen(false);
                setReason("");
                setFeedback(null);
            }} variant="secondary">
                {i18n.t("caseUi.flow.cancel")}
              </Button>
              <Button type="submit" className="" disabled={!pauseReasonValid || pending} variant="secondary">
                <Icon name={pending ? "clock" : "activity"} size={15}/>
                {pending ? i18n.t("caseUi.flow.processing") : i18n.t("caseUi.flow.confirmPause")}
              </Button>
            </div>
          </form>) : (<Button type="button" className="mt-4 ui-fit" disabled={pending} onClick={() => {
                setPauseEditorOpen(true);
                setFeedback(null);
            }} variant="weak">
            <Icon name="activity" size={15}/>
            {i18n.t("caseUi.flow.pause")}
          </Button>)) : null}

      {canResume ? (<Button type="button" className="mt-4 ui-fit" disabled={pending} onClick={() => void submit("resume")} variant="primary">
          <Icon name={pending ? "clock" : "arrow-right"} size={15}/>
          {pending ? i18n.t("caseUi.flow.processing") : i18n.t("caseUi.flow.resume")}
        </Button>) : null}

      {feedback ? (<div className={`ui-notice mt-4 ${feedback.kind === "success" ? "" : "warning"}`} role={feedback.kind === "success" ? "status" : "alert"}>
          <Icon name={feedback.kind === "success" ? "check-circle" : "activity"} size={15}/>
          <span><CopyText value={feedback.message} /></span>
        </div>) : null}
    </Card><CaseSystemDataEntry><DataList items={[{label: i18n.t("caseUi.flow.caseVersion"), value: recordVersion}, {label: i18n.t("caseUi.flow.dataVersion"), value: recordVersion}]} /></CaseSystemDataEntry></>);
}
function stageLabel(stage: CaseWorkspaceStage): string {
    if (stage === "signed")
        return i18n.t("caseUi.stage.signed");
    if (stage === "background_collection")
        return i18n.t("caseUi.stage.background_collection");
    if (stage === "school_selection_confirmed")
        return i18n.t("caseUi.stage.school_selection_confirmed");
    if (stage === "application_in_progress")
        return i18n.t("caseUi.stage.application_in_progress");
    return i18n.t("caseUi.stage.closed");
}
function workflowStatusLabel(status: CaseWorkflowStatus): string {
    if (status === "active")
        return i18n.t("caseUi.status.active");
    if (status === "paused")
        return i18n.t("caseUi.status.paused");
    if (status === "termination_pending")
        return i18n.t("caseUi.status.termination_pending");
    return i18n.t("caseUi.stage.closed");
}

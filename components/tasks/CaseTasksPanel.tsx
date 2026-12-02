"use client";
import { Card, Button, FieldInput, FieldSelect, TextArea } from "@/components/ui/standard";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@/components/workspace/Icon";
import { useCaseWorkflowContext } from "@/components/cases/CaseWorkflowContext";
import { getWorkspaceAccessSnapshot } from "@/modules/access/client";
import { TaskIdempotencyAttempt, classifyTaskFailure, createTask, createTaskFingerprint, getTaskAssigneeOptions, listTasks, type CaseWorkspaceTask, type TaskAssignee, } from "@/modules/tasks/client";
import { taskAssigneeRoleLabel, TaskListItem, TaskPageState } from "./task-ui";
type LoadState = "loading" | "ready" | "unauthenticated" | "denied" | "unavailable";
type OptionsState = "idle" | "loading" | "ready" | "unavailable";
type Notice = "success" | "validation" | "conflict" | "denied" | "unavailable" | null;
export function CaseTasksPanel({ caseId }: {
    readonly caseId: string;
}) {
    const { t } = useTranslation();
    const { workflowStatus } = useCaseWorkflowContext();
    const mounted = useRef(false);
    const controller = useRef<AbortController | null>(null);
    const optionsController = useRef<AbortController | null>(null);
    const submitting = useRef(false);
    const attempt = useRef<TaskIdempotencyAttempt | null>(null);
    const titleInput = useRef<HTMLInputElement | null>(null);
    if (attempt.current === null)
        attempt.current = new TaskIdempotencyAttempt();
    const [state, setState] = useState<LoadState>("loading");
    const [panelOpen, setPanelOpen] = useState(false);
    const [createOpen, setCreateOpen] = useState(false);
    const [tasks, setTasks] = useState<readonly CaseWorkspaceTask[]>([]);
    const [canCreate, setCanCreate] = useState(false);
    const [optionsState, setOptionsState] = useState<OptionsState>("idle");
    const [assignees, setAssignees] = useState<readonly TaskAssignee[]>([]);
    const [title, setTitle] = useState("");
    const [brief, setBrief] = useState("");
    const [dueLocal, setDueLocal] = useState("");
    const [assigneeId, setAssigneeId] = useState("");
    const [pending, setPending] = useState(false);
    const [notice, setNotice] = useState<Notice>(null);
    const load = useCallback(async () => {
        controller.current?.abort();
        const nextController = new AbortController();
        controller.current = nextController;
        setState("loading");
        optionsController.current?.abort();
        optionsController.current = null;
        setOptionsState("idle");
        setPanelOpen(false);
        setCreateOpen(false);
        try {
            const [taskResult, access] = await Promise.all([
                listTasks(caseId, nextController.signal),
                getWorkspaceAccessSnapshot(nextController.signal),
            ]);
            if (!mounted.current || nextController.signal.aborted)
                return;
            if (!access.capabilities.some((capability) => String(capability) === "tasks.read")) {
                setTasks([]);
                setCanCreate(false);
                setState("denied");
                return;
            }
            if (taskResult.audience !== "case_workspace")
                throw new TypeError("Invalid Case task audience.");
            setTasks(taskResult.tasks);
            const createAllowed = workflowStatus === "active" &&
                access.capabilities.some((capability) => String(capability) === "tasks.create");
            setCanCreate(createAllowed);
            setState("ready");
        }
        catch (error) {
            if (!mounted.current || nextController.signal.aborted)
                return;
            const failure = classifyTaskFailure(error);
            setTasks([]);
            setCanCreate(false);
            setAssignees([]);
            setOptionsState("idle");
            setState(failure === "unauthenticated" ? "unauthenticated" : failure === "forbidden" || failure === "not_found" ? "denied" : "unavailable");
        }
        finally {
            if (controller.current === nextController)
                controller.current = null;
        }
    }, [caseId, workflowStatus]);
    const openCreate = useCallback(() => {
        if (!canCreate || workflowStatus !== "active")
            return;
        setPanelOpen(true);
        setCreateOpen(true);
        if (optionsState !== "idle")
            return;
        const nextController = new AbortController();
        optionsController.current?.abort();
        optionsController.current = nextController;
        setOptionsState("loading");
        void getTaskAssigneeOptions(caseId, nextController.signal)
            .then((options) => {
            if (!mounted.current || nextController.signal.aborted)
                return;
            setAssignees(options.assignees);
            setOptionsState("ready");
        })
            .catch(() => {
            if (!mounted.current || nextController.signal.aborted)
                return;
            setAssignees([]);
            setOptionsState("unavailable");
        })
            .finally(() => {
            if (optionsController.current === nextController)
                optionsController.current = null;
        });
    }, [canCreate, caseId, optionsState, workflowStatus]);
    useEffect(() => {
        mounted.current = true;
        queueMicrotask(() => { if (mounted.current)
            void load(); });
        return () => {
            mounted.current = false;
            controller.current?.abort();
            optionsController.current?.abort();
        };
    }, [load]);
    function draftChanged() {
        attempt.current!.rotate();
        setNotice(null);
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting.current || pending || !canCreate || optionsState !== "ready")
            return;
        const dueValue = new FormData(event.currentTarget).get("due_local");
        const dueAt = hongKongLocalToIso(typeof dueValue === "string" ? dueValue : dueLocal);
        if (title.trim().length < 1 || title.trim().length > 300 || brief.trim().length < 1 || brief.trim().length > 4000 || dueAt === null || assigneeId === "") {
            setNotice("validation");
            return;
        }
        const input = {
            case_id: caseId,
            title: title.trim(),
            task_brief: brief.trim(),
            due_at: dueAt,
            assignee_user_id: assigneeId,
        } as const;
        submitting.current = true;
        setPending(true);
        setNotice(null);
        try {
            const receipt = await createTask(input, attempt.current!.keyFor(createTaskFingerprint(input)));
            const authoritative = await listTasks(caseId);
            if (authoritative.audience !== "case_workspace")
                throw new TypeError("Invalid Case task audience.");
            const created = authoritative.tasks.find((task) => task.id === receipt.id);
            if (!created || created.record_version !== receipt.record_version)
                throw new TypeError("Task authority mismatch.");
            if (!mounted.current)
                return;
            attempt.current!.complete();
            setTasks(authoritative.tasks);
            setTitle("");
            setBrief("");
            setDueLocal("");
            setAssigneeId("");
            setNotice("success");
            queueMicrotask(() => titleInput.current?.focus());
        }
        catch (error) {
            if (!mounted.current)
                return;
            const failure = classifyTaskFailure(error);
            if (failure !== "unavailable")
                attempt.current!.rotate();
            setNotice(failure === "validation" ? "validation"
                : failure === "conflict" || failure === "stale" ? "conflict"
                    : failure === "forbidden" || failure === "unauthenticated" || failure === "not_found" ? "denied"
                        : "unavailable");
        }
        finally {
            submitting.current = false;
            if (mounted.current)
                setPending(false);
        }
    }
    return (<Card id="tasks" className="ui-standard space-y-5" aria-labelledby="case-tasks-heading" aria-busy={state === "loading"}>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div>
          <h3 id="case-tasks-heading" className="ui-card-title">{t("taskUi.case.title")}</h3>
        </div>
        <div className="flex flex-wrap gap-2 sm:shrink-0">
          {state === "ready" && canCreate ? <Button type="button" className="justify-center" onClick={createOpen ? () => setCreateOpen(false) : openCreate} aria-expanded={createOpen} aria-controls="case-task-create-form" variant="text"><Icon name={createOpen ? "x" : "plus"} size={15}/>{t(createOpen ? "taskUi.case.collapseCreate" : "taskUi.case.create")}</Button> : null}
          <Button type="button" className="justify-center" onClick={() => setPanelOpen((open) => !open)} aria-expanded={panelOpen} aria-controls="case-task-content" variant="secondary"><Icon name={panelOpen ? "x" : "chevron-right"} size={15}/>{t(panelOpen ? "taskUi.case.collapse" : "taskUi.case.view")}</Button>
        </div>
      </div>

      {panelOpen ? <div id="case-task-content" className="space-y-5">
        {state === "loading" ? <TaskPageState standard title={t("taskUi.case.loading")} detail={t("taskUi.pleaseWait")}/> : null}
        {state === "unauthenticated" ? <TaskPageState standard title={t("taskUi.sessionExpired")} detail={t("taskUi.case.sessionExpiredDetail")} login/> : null}
        {state === "denied" ? <TaskPageState standard title={t("taskUi.case.denied")} detail={t("taskUi.case.deniedDetail")}/> : null}
        {state === "unavailable" ? <TaskPageState standard title={t("taskUi.unavailable")} detail={t("taskUi.retryLater")} onRetry={() => void load()}/> : null}

      {state === "ready" && canCreate && createOpen ? (<div id="case-task-create-form" className="border-y py-5 space-y-4">
          <div><h4 className="text-sm font-semibold">{t("taskUi.case.create")}</h4><p className="ui-muted">{t("taskUi.case.createHint")}</p></div>
          {optionsState === "unavailable" ? <div className="ui-notice warning" role="alert"><Icon name="x" size={15}/><span>{t("taskUi.case.assigneesUnavailable")}</span></div> : null}
          <form className="grid grid-cols-1 md:grid-cols-2 gap-4" onSubmit={submit} aria-busy={pending}>
            <label className="ui-field"><span>{t("taskUi.case.taskTitle")} *</span><FieldInput aria-label={t("taskUi.case.taskTitle")} ref={titleInput} value={title} maxLength={300} required disabled={pending} onChange={(event) => { draftChanged(); setTitle(event.target.value); }}/></label>
            <label className="ui-field"><span>{t("taskUi.assignee")} *</span><FieldSelect aria-label={t("taskUi.assignee")} value={assigneeId} required disabled={pending || optionsState !== "ready"} onChange={(event) => { draftChanged(); setAssigneeId(event.target.value); }}><option value="">{t(optionsState === "loading" ? "taskUi.case.loadingAssignees" : "taskUi.case.chooseAssignee")}</option>{assignees.map((assignee) => <option value={assignee.id} key={assignee.id}>{assignee.label} · {taskAssigneeRoleLabel(assignee.role)}</option>)}</FieldSelect></label>
            <label className="ui-field md:col-span-2"><span>{t("taskUi.case.brief")} *</span><TextArea aria-label={t("taskUi.case.brief")} value={brief} maxLength={4000} rows={4} required disabled={pending} onChange={(event) => { draftChanged(); setBrief(event.target.value); }}/></label>
            <label className="ui-field"><span>{t("taskUi.case.dueLocal")} *</span><FieldInput aria-label={t("taskUi.case.dueLocal")} name="due_local" type="datetime-local" value={dueLocal} required disabled={pending} onInput={(event) => { draftChanged(); setDueLocal(event.currentTarget.value); }} onBlur={(event) => setDueLocal(event.currentTarget.value)} onChange={(event) => { draftChanged(); setDueLocal(event.target.value); }}/></label>
            <div className="flex items-end justify-end"><Button type="submit" className="justify-center min-w-32" disabled={pending || optionsState !== "ready"} aria-busy={pending} variant="primary"><Icon name={pending ? "clock" : "plus"} size={15}/>{t(pending ? "taskUi.case.creating" : "taskUi.case.submit")}</Button></div>
          </form>
          <CreateNotice notice={notice}/>
        </div>) : null}

      {state === "ready" && workflowStatus === "paused" ? (<div className="ui-notice" role="status"><Icon name="shield" size={15}/><span>{t("taskUi.case.paused")}</span></div>) : null}

      {state === "ready" && tasks.length === 0 ? <TaskPageState standard title={t("taskUi.case.empty")} detail={t("taskUi.case.emptyDetail")}/> : null}
      {state === "ready" && tasks.length > 0 ? <ul>{tasks.map((task) => <TaskListItem key={task.id} task={task} standard/>)}</ul> : null}
      </div> : null}
    </Card>);
}
function CreateNotice({ notice }: {
    readonly notice: Notice;
}) {
    const { t } = useTranslation();
    if (notice === null)
        return null;
    const message = t(`taskUi.case.notice.${notice}`);
    return <div className={notice === "success" ? "ui-notice" : "ui-notice warning"} role={notice === "success" ? "status" : "alert"}><Icon name={notice === "success" ? "check-circle" : "x"} size={15}/><span>{message}</span></div>;
}
function hongKongLocalToIso(value: string): string | null {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))
        return null;
    const date = new Date(`${value}:00+08:00`);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

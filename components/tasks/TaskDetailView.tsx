"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useTranslation } from 'react-i18next';
import { Page, PageHeader, Card, DataList, Notice, SystemData, Tag } from '@/components/ui/standard';
import { getWorkspaceAccessSnapshot } from "@/modules/access/client";
import {
  classifyTaskFailure,
  getTask,
  type TaskDetailResult,
} from "@/modules/tasks/client";
import { AutomaticTaskTransitionControls, type AutomaticTaskOutcome } from "./AutomaticTaskTransitionControls";
import { TaskAssignmentRevocationControl } from "./TaskAssignmentRevocationControl";
import { TaskDocumentLinks } from "./TaskDocumentLinks";
import { TaskTransitionControls } from "./TaskTransitionControls";
import { taskAssigneeRoleLabel, TaskAudienceNotice, TaskKindPill, TaskPageState, TaskStatePill, formatTaskDate, taskStateLabel } from "./task-ui";

type LoadState = "loading" | "ready" | "assignment_ended" | "unauthenticated" | "denied" | "not_found" | "unavailable";

export function TaskDetailView({ taskId }: { readonly taskId: string }) {
  const { t } = useTranslation();
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [result, setResult] = useState<TaskDetailResult | null>(null);
  const [canTransition, setCanTransition] = useState(false);
  const [actorUserId, setActorUserId] = useState<string | null>(null);
  const [transitionOutcome, setTransitionOutcome] = useState<"manual" | AutomaticTaskOutcome | null>(null);

  const load = useCallback(async () => {
    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    setState("loading");
    setTransitionOutcome(null);
    try {
      const [task, access] = await Promise.all([
        getTask(taskId, nextController.signal),
        getWorkspaceAccessSnapshot(nextController.signal),
      ]);
      if (!mounted.current || nextController.signal.aborted) return;
      if (!access.capabilities.some((capability) => String(capability) === "tasks.read")) {
        setResult(null);
        setCanTransition(false);
        setActorUserId(null);
        setState("denied");
        return;
      }
      setResult(task);
      setActorUserId(access.user_id);
      setCanTransition(access.capabilities.some((capability) => String(capability) === "tasks.transition"));
      setState("ready");
    } catch (error) {
      if (!mounted.current || nextController.signal.aborted) return;
      const failure = classifyTaskFailure(error);
      setResult(null);
      setCanTransition(false);
      setActorUserId(null);
      setState(failure === "unauthenticated" ? "unauthenticated" : failure === "forbidden" ? "denied" : failure === "not_found" ? "not_found" : "unavailable");
    } finally {
      if (controller.current === nextController) controller.current = null;
    }
  }, [taskId]);

  useEffect(() => {
    mounted.current = true;
    queueMicrotask(() => { if (mounted.current) void load(); });
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, [load]);

  if (state !== "ready" || result === null) {
    const content = state === "loading" ? ["taskUi.loading", "taskUi.pleaseWait"]
      : state === "assignment_ended" ? ["taskUi.assignmentEnded", "taskUi.assignmentEndedDetail"]
      : state === "unauthenticated" ? ["taskUi.sessionExpired", "taskUi.sessionExpiredDetail"]
        : state === "denied" ? ["taskUi.denied", "taskUi.deniedDetail"]
          : state === "not_found" ? ["taskUi.notFound", "taskUi.notFoundDetail"]
            : ["taskUi.unavailable", "taskUi.retryLater"];
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <TaskPageState title={t(content[0])} detail={t(content[1])} login={state === "unauthenticated"} onRetry={state === "unavailable" ? () => void load() : undefined} />
        {state === "assignment_ended" || state === "denied" || state === "not_found" ? <div className="flex justify-center"><Link href="/tasks" className="ui-button ui-primary">{t("workUi.backTasks")}</Link></div> : null}
      </div>
    );
  }

  const task = result.task;
  const internal = result.audience === "case_workspace";
  return (
    <Page>
      <Link href="/tasks" className="ui-link">← {t('workUi.backTasks')}</Link>
      <PageHeader title={task.title}>
        <div className="ui-actions"><TaskKindPill kind={task.task_kind} />{task.is_overdue && <Tag tone="warning">{t("workUi.overdue")}</Tag>}<TaskStatePill state={task.state} /></div>
      </PageHeader>
      <TaskAudienceNotice audience={result.audience} />
      <Card title={t("taskUi.workContent")}>
        {task.task_brief && <p>{task.task_brief}</p>}
        <DataList items={[
          { label: t("workUi.due"), value: formatTaskDate(task.due_at) },
          { label: t("taskUi.updatedAt"), value: formatTaskDate(task.updated_at) },
          ...(task.current_assignment ? [{ label: t("taskUi.currentAssignment"), value: `${task.current_assignment.assignee_label ?? taskAssigneeRoleLabel(task.current_assignment.assignee_role)} · ${taskStateLabel(task.current_assignment.status)}` }] : []),
          ...(internal ? [{ label: t("taskUi.assignee"), value: result.task.assignee.label }, { label: t("taskUi.caseLabel"), value: <Link href={`/cases/${result.task.case_id}`} className="ui-link">{result.task.case_number}</Link> }] : []),
        ]} />
      </Card>
      {transitionOutcome ? (
        <Notice warning={transitionOutcome === "stale" || transitionOutcome === "target_pending"}>{t(`taskUi.outcome.${transitionOutcome === "target_pending" || transitionOutcome === "target_completed" || transitionOutcome === "stale" ? transitionOutcome : "manual"}`)}</Notice>
      ) : null}
      {task.state === "completed" || (task.available_transitions.length === 0 && task.allowed_actions.length === 0) ? (
        <Notice>{t("taskUi.readOnly")}</Notice>
      ) : null}
      {task.completion_history && task.completion_history.length > 0 && <SystemData title={t('manualTaskNote.history')}>
        {task.completion_history.map((entry, index) => <DataList key={index} items={[
          { label: formatTaskDate(entry.completed_at), value: entry.note || t('manualTaskNote.legacy') },
        ]} />)}
      </SystemData>}
      <TaskDocumentLinks taskId={task.id} taskVersion={task.record_version} kind={task.task_kind}/>
      {canTransition && result.audience==="case_workspace" && "case_id" in result.task && task.allowed_actions.includes("revoke_access") ? (
        <TaskAssignmentRevocationControl task={result.task} onUpdate={(next)=>{setResult(next);setTransitionOutcome(null);}}/>
      ) : null}
      {canTransition && task.task_kind === "manual" && task.available_transitions.length > 0 ? (
        <TaskTransitionControls
          task={task}
          caseId={internal ? result.task.case_id : undefined}
          onAuthoritativeChange={(next, outcome) => {
            setResult(next);
            setTransitionOutcome(outcome === "success" ? "manual" : "stale");
            setCanTransition(true);
          }}
          onAssignmentEnded={() => {
            setResult(null);
            setCanTransition(false);
            setTransitionOutcome(null);
            setState("assignment_ended");
          }}
        />
      ) : null}
      {canTransition && task.task_kind !== "manual" && actorUserId !== null && (task.allowed_actions.length > 0) ? (
        <AutomaticTaskTransitionControls
          task={task}
          actorUserId={actorUserId}
          onAuthoritativeChange={(next, outcome) => {
            setResult(next);
            setTransitionOutcome(outcome);
            setCanTransition(true);
          }}
          onAssignmentEnded={() => {
            setResult(null);
            setCanTransition(false);
            setTransitionOutcome(null);
            setState("assignment_ended");
          }}
        />
      ) : null}
      <SystemData><DataList items={[{ label: t('workUi.taskId'), value: task.id }, { label: t('workUi.version'), value: task.record_version }]} /></SystemData>
    </Page>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Icon } from "@/components/workspace/Icon";
import { useTranslation } from 'react-i18next';
import { Page, PageHeader, Card, DataList, SystemData, Tag } from '@/components/ui/standard';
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
    const content = state === "loading" ? ["正在載入任務", "請稍候。"]
      : state === "assignment_ended" ? ["任務已更新", "此指派已結束，任務已從你的工作清單移除。"]
      : state === "unauthenticated" ? ["工作階段已失效", "請重新登入後查看任務。"]
        : state === "denied" ? ["無法查看任務", "目前帳號不能查看這項任務。"]
          : state === "not_found" ? ["找不到任務", "這項任務不存在或目前帳號不可查看。"]
            : ["任務服務暫時不可用", "請稍後重試。"];
    return (
      <div className="max-w-3xl mx-auto space-y-4">
        <TaskPageState standard title={content[0]} detail={content[1]} login={state === "unauthenticated"} onRetry={state === "unavailable" ? () => void load() : undefined} />
        {state === "assignment_ended" ? <div className="flex justify-center"><Link href="/tasks" className="primary-button">返回任務清單</Link></div> : null}
      </div>
    );
  }

  const task = result.task;
  const internal = result.audience === "case_workspace";
  return (
    <Page>
      <Link href="/tasks" className="ui-link">← {t('workUi.backTasks')}</Link>
      <PageHeader title={task.title}>
        <div className="ui-actions"><TaskKindPill kind={task.task_kind} />{task.is_overdue && <Tag tone="warning">已逾期</Tag>}<TaskStatePill state={task.state} /></div>
      </PageHeader>
      <TaskAudienceNotice audience={result.audience} />
      <Card title="工作內容">
        {task.task_brief && <p>{task.task_brief}</p>}
        <DataList items={[
          { label: '到期時間', value: formatTaskDate(task.due_at) },
          { label: '最後更新', value: formatTaskDate(task.updated_at) },
          ...(task.current_assignment ? [{ label: '目前指派', value: `${task.current_assignment.assignee_label ?? taskAssigneeRoleLabel(task.current_assignment.assignee_role)} · ${taskStateLabel(task.current_assignment.status)}` }] : []),
          ...(internal ? [{ label: '負責人', value: result.task.assignee.label }, { label: '案件', value: <Link href={`/cases/${result.task.case_id}`} className="ui-link">{result.task.case_number}</Link> }] : []),
        ]} />
      </Card>
      {transitionOutcome ? (
        <div className="inline-callout" role="status">
          <Icon name={transitionOutcome === "target_pending" ? "clock" : "check-circle"} size={15} />
          <span>{transitionOutcome === "target_pending"
            ? "任務已完成，學校目標待自動恢復。"
            : transitionOutcome === "target_completed"
              ? "任務已完成，學校申請狀態已同步更新。"
              : transitionOutcome === "stale"
                ? "任務已有較新版本，內容已重新載入。"
                : "任務已更新，內容已重新載入。"}</span>
        </div>
      ) : null}
      {task.state === "completed" || (task.available_transitions.length === 0 && task.allowed_actions.length === 0) ? (
        <div className="inline-callout" role="status"><Icon name="shield" size={15} /><span>此任務目前為唯讀。</span></div>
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

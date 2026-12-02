"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import Link from "next/link";
import { useTranslation } from 'react-i18next';
import { Page, PageHeader, Card, Select, Table, Tag } from '@/components/ui/standard';
import { taskDueLabel } from './task-due';
import { getWorkspaceAccessSnapshot } from "@/modules/access/client";
import {
  classifyTaskFailure,
  listTasks,
  type TaskListResult,
  type CaseWorkspaceTask,
} from "@/modules/tasks/client";
import { TASK_STATES, type TaskState } from "@/modules/tasks/public";
import {
  TaskAudienceNotice,
  formatTaskDate,
  TaskStatePill,
  TaskKindPill,
  TaskPageState,
  taskStateLabel,
} from "./task-ui";

type LoadState = "loading" | "ready" | "unauthenticated" | "denied" | "unavailable";
type TaskFilter = "all" | TaskState;

export function TasksDirectory() {
  const { t } = useTranslation();
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [result, setResult] = useState<TaskListResult | null>(null);
  const [filter, setFilter] = useState<TaskFilter>("all");

  const load = useCallback(async () => {
    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    setState("loading");
    try {
      const [tasks, access] = await Promise.all([
        listTasks(undefined, nextController.signal),
        getWorkspaceAccessSnapshot(nextController.signal),
      ]);
      if (!mounted.current || nextController.signal.aborted) return;
      if (!access.capabilities.some((capability) => String(capability) === "tasks.read")) {
        setResult(null);
        setState("denied");
        return;
      }
      setResult(tasks);
      setState("ready");
    } catch (error) {
      if (!mounted.current || nextController.signal.aborted) return;
      const failure = classifyTaskFailure(error);
      setResult(null);
      setState(failure === "unauthenticated" ? "unauthenticated" : failure === "forbidden" ? "denied" : "unavailable");
    } finally {
      if (controller.current === nextController) controller.current = null;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    queueMicrotask(() => { if (mounted.current) void load(); });
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, [load]);

  const tasks = result?.tasks.filter((task) => filter === "all" || task.state === filter) ?? [];

  return (
    <Page>
      <PageHeader title={t("taskUi.title")} description={t("taskUi.description")} />
      {result ? <TaskAudienceNotice audience={result.audience} /> : null}

      <Card title={t("taskUi.workList")} aria-busy={state === "loading"}>
        <Select label={t("taskUi.filterLabel")} value={filter} disabled={state === "loading"} onChange={event => setFilter(event.target.value as TaskFilter)}>
          <option value="all">{t("taskUi.allStates")}</option>
          {TASK_STATES.map(taskState => <option value={taskState} key={taskState}>{taskStateLabel(taskState)}</option>)}
        </Select>
        {state === "loading" ? <TaskPageState standard title={t("taskUi.loading")} detail={t("taskUi.pleaseWait")} /> : null}
        {state === "unauthenticated" ? <TaskPageState standard title={t("taskUi.sessionExpired")} detail={t("taskUi.sessionExpiredDetail")} login /> : null}
        {state === "denied" ? <TaskPageState standard title={t("taskUi.denied")} detail={t("taskUi.deniedListDetail")} /> : null}
        {state === "unavailable" ? <TaskPageState standard title={t("taskUi.unavailable")} detail={t("taskUi.retryLater")} onRetry={() => void load()} /> : null}
        {state === "ready" && tasks.length === 0 ? <TaskPageState standard title={t("taskUi.empty")} detail={t("taskUi.emptyDetail")} /> : null}
        {state === "ready" && tasks.length > 0 ? <Table headings={[t('workUi.task'), t('workUi.due'), t('workUi.status')]}>
          {tasks.map(task => <tr key={task.id}>
            <td><Link href={`/tasks/${task.id}`} className="ui-link"><strong>{task.title}</strong></Link><p className="ui-muted">{task.task_brief}</p><p className="ui-muted">{"assignee" in task ? (task as CaseWorkspaceTask).assignee.label : task.current_assignment?.assignee_label}</p></td>
            <td><time dateTime={task.due_at}>{formatTaskDate(task.due_at)}</time>{taskDueLabel(task.due_at, task.state) && <Tag tone="warning">{t(`workUi.${taskDueLabel(task.due_at, task.state)}`)}</Tag>}</td>
            <td><div className="ui-actions"><TaskKindPill kind={task.task_kind} /><TaskStatePill state={task.state} /></div></td>
          </tr>)}
        </Table> : null}
        {state === 'ready' && <p className="ui-muted">{t('workUi.count', { count: tasks.length })}</p>}
      </Card>
    </Page>
  );
}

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
      <PageHeader title="任務" description="查看目前可處理的案件任務和到期時間。" />
      {result ? <TaskAudienceNotice audience={result.audience} /> : null}

      <Card title="工作清單" aria-busy={state === "loading"}>
        <Select label="篩選任務狀態" value={filter} disabled={state === "loading"} onChange={event => setFilter(event.target.value as TaskFilter)}>
          <option value="all">全部狀態</option>
          {TASK_STATES.map(taskState => <option value={taskState} key={taskState}>{taskStateLabel(taskState)}</option>)}
        </Select>
        {state === "loading" ? <TaskPageState standard title="正在載入任務" detail="請稍候。" /> : null}
        {state === "unauthenticated" ? <TaskPageState standard title="工作階段已失效" detail="請重新登入後查看任務。" login /> : null}
        {state === "denied" ? <TaskPageState standard title="無法查看任務" detail="目前帳號沒有查看任務的權限。" /> : null}
        {state === "unavailable" ? <TaskPageState standard title="任務服務暫時不可用" detail="請稍後重試。" onRetry={() => void load()} /> : null}
        {state === "ready" && tasks.length === 0 ? <TaskPageState standard title="目前沒有任務" detail="此篩選條件下沒有可顯示的任務。" /> : null}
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

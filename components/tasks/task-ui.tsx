import Link from "next/link";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { Button, Empty, Notice, Tag } from "@/components/ui/standard";

import { Icon } from "@/components/workspace/Icon";
import type {
  AssignedTask,
  CaseWorkspaceTask,
  TaskAudience,
  TaskKind,
} from "@/modules/tasks/client";
import type { TaskState } from "@/modules/tasks/public";

export type TaskViewItem = CaseWorkspaceTask | AssignedTask;

export function TaskStatePill({ state }: { readonly state: TaskState }) {
  useTranslation();
  const tone = state === "approved" || state === "completed" ? "primary"
    : ["assigned", "awaiting_reassignment", "rejected", "overdue"].includes(state) ? "warning" : "neutral";
  return <Tag tone={tone}>{taskStateLabel(state)}</Tag>;
}

export function TaskAudienceNotice({ audience }: { readonly audience: TaskAudience }) {
  const { t } = useTranslation();
  if (audience === "case_workspace") return null;
  return <Notice>{t("taskUi.audienceNotice")}</Notice>;
}

export function TaskKindPill({ kind }: { readonly kind: TaskKind }) {
  useTranslation();
  return <Tag>{taskKindLabel(kind)}</Tag>;
}

export function TaskListItem({ task, standard = false }: { readonly task: TaskViewItem; readonly standard?: boolean }) {
  const { t } = useTranslation();
  const internal = "case_id" in task;
  if (standard) {
    return <li className="ui-inset ui-stack">
      <Link href={`/tasks/${task.id}`} className="ui-link"><strong>{task.title}</strong></Link>
      <p>{task.task_brief}</p>
      <div className="ui-actions ui-muted">
        <span>{t("taskUi.duePrefix")}<time dateTime={task.due_at}>{formatTaskDate(task.due_at)}</time></span>
        {internal ? <Link href={`/cases/${task.case_id}`} className="ui-link">{t("taskUi.caseNumber", { number: task.case_number })}</Link> : null}
        {internal ? <span>{t("taskUi.assigneePrefix")}{task.assignee.label}</span> : null}
      </div>
      <div className="ui-actions">
        <Tag>{taskKindLabel(task.task_kind)}</Tag>
        {task.is_overdue ? <Tag tone="warning">{t("workUi.overdue")}</Tag> : null}
        <Tag tone={task.state === "approved" || task.state === "completed" ? "primary" : task.state === "rejected" || task.state === "cancelled" || task.state === "overdue" ? "warning" : "neutral"}>{taskStateLabel(task.state)}</Tag>
      </div>
    </li>;
  }
  return (
    <li className="py-4 border-b last:border-b-0" style={{ borderColor: "var(--border-subtle)" }}>
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 min-w-0">
        <div className="min-w-0 space-y-1">
          <Link href={`/tasks/${task.id}`} className="table-primary break-words">{task.title}</Link>
          <p className="text-sm leading-6 break-words line-clamp-2" style={{ color: "var(--text-secondary)" }}>
            {task.task_brief}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--text-muted)" }}>
            <span>{t("taskUi.duePrefix")}<time dateTime={task.due_at}>{formatTaskDate(task.due_at)}</time></span>
            {internal ? <Link href={`/cases/${task.case_id}`} className="quiet-link">{t("taskUi.caseNumber", { number: task.case_number })}</Link> : null}
            {internal ? <span>{t("taskUi.assigneePrefix")}{task.assignee.label}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <TaskKindPill kind={task.task_kind} />
          {task.is_overdue ? <span className="status-pill status-warning">{t("workUi.overdue")}</span> : null}
          <TaskStatePill state={task.state} />
        </div>
      </div>
    </li>
  );
}

export function TaskPageState({
  title,
  detail,
  login,
  onRetry,
  standard = false,
}: {
  readonly title: string;
  readonly detail: string;
  readonly login?: boolean;
  readonly onRetry?: () => void;
  readonly standard?: boolean;
}) {
  const { t } = useTranslation();
  if (standard) {
    return <Empty title={title} detail={detail} action={<>
      {login ? <Link href="/login" className="ui-button ui-secondary">{t("taskUi.relogin")}</Link> : null}
      {onRetry ? <Button variant="secondary" onClick={onRetry}>{t("taskUi.reload")}</Button> : null}
    </>} />;
  }
  return (
    <div className="empty-state">
      <Icon name={onRetry ? "x" : "clipboard"} size={20} />
      <strong>{title}</strong>
      <span>{detail}</span>
      {login ? <Link href="/login" className="primary-button mt-3">{t("taskUi.relogin")}</Link> : null}
      {onRetry ? <button type="button" className="secondary-button mt-3" onClick={onRetry}>{t("taskUi.reload")}</button> : null}
    </div>
  );
}

const TASK_STATE_KEYS = new Set(["created", "assigned", "accepted", "awaiting_reassignment", "rejected", "reassigned", "completed", "approved", "overdue", "cancelled"]);
const TRANSITION_KEYS = new Set(["accepted", "awaiting_reassignment", "rejected", "reassigned", "completed", "approved", "cancelled"]);

/** Plain helpers read the shared i18n instance; callers re-render through useTranslation on language change. */
export function taskStateLabel(state: TaskState | string): string {
  return TASK_STATE_KEYS.has(state) ? i18n.t(`taskUi.state.${state}`) : i18n.t("taskUi.stateFallback");
}

export function transitionLabel(state: TaskState): string {
  return TRANSITION_KEYS.has(state) ? i18n.t(`taskUi.transition.${state}`) : taskStateLabel(state);
}

export function taskKindLabel(kind: TaskKind | string): string {
  return i18n.t(`taskUi.kind.${kind === "application_prepare_submit" || kind === "interview_support" ? kind : "manual"}`);
}

export function formatTaskDate(value: string): string {
  return new Intl.DateTimeFormat(i18n.language === "en" ? "en-GB" : "zh-HK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Hong_Kong",
  }).format(new Date(value));
}

export function taskAssigneeRoleLabel(role: string): string {
  if (role === "advisor" || role === "contractor" || role === "founder") return i18n.t(`taskUi.role.${role}`);
  return ({ l1: "L1", l2: "L2", l3: "L3" } as Record<string, string>)[role] ?? role;
}

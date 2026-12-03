import Link from "next/link";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { Button, Empty, Notice, Tag } from "@/components/ui/standard";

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

export function TaskListItem({ task }: { readonly task: TaskViewItem }) {
  const { t } = useTranslation();
  const internal = "case_id" in task;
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

export function TaskPageState({
  title,
  detail,
  login,
  onRetry,
}: {
  readonly title: string;
  readonly detail: string;
  readonly login?: boolean;
  readonly onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return <Empty title={title} detail={detail} action={<>
    {login ? <Link href="/login" className="ui-button ui-secondary">{t("taskUi.relogin")}</Link> : null}
    {onRetry ? <Button variant="secondary" onClick={onRetry}>{t("taskUi.reload")}</Button> : null}
  </>} />;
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

import "server-only";
import { requiresManualCompletionNote, hasManualCompletionNote } from "../domain/manual-completion.ts";
import { evaluateTrialAccess, evaluateTrialTaskAssignment, type K12BusinessCategory } from "../../access/public.ts";
import { loadTrialPrincipal } from "../../access/server.ts";

import { appendAtomicMutationEffects } from "../../audit/server.ts";
import { hashRequestPayload } from "../../shared/public.ts";
import type { TenantTransaction, TenantTransactionRunner } from "../../shared/server.ts";
import { hasRelease1TaskPolicyContent, RELEASE_1_TASK_INITIAL_STATE } from "../domain/release1-policy.ts";
import type { TaskActorRole, TaskState, TaskTransitionRule } from "../domain/contract.ts";
import {
  TaskWorkspaceError,
  isTaskWorkspaceError,
  type AvailableTaskTransitionView,
  type TaskAcknowledgement,
  type TaskActorContext,
  type TaskAssigneeView,
  type TaskAssigneeRole,
  type TaskCollectionView,
  type TaskDetailView,
  type TaskOptionsView,
  type TaskView,
  type TaskWorkspaceRepository,
} from "../application/workspace-service.ts";

const CREATE_OPERATION = "tasks.create";
const TRANSITION_OPERATION = "tasks.transition";
const REFERENCE = /^([0-9a-f-]{36}):(\d{1,16})$/i;

interface ReceiptRow extends Record<string, unknown> { request_hash: string; state: string; result_reference: string | null; response_hash: string | null }
interface TaskRow extends Record<string, unknown> {
  id: string; service_case_id: string; case_number: string; title: string; school_target_id: string | null; task_brief: string; due_at: Date | string;
  task_kind: "application_prepare_submit" | "interview_support" | "manual";
  state: TaskState; assignee_user_id: string; assignee_role: TaskAssigneeRole; assignee_redaction_profile: string | null;
  assignee_binding_id: string; owner_user_id: string; primary_user_id: string; primary_role: string;
  record_version: number | string; updated_at: Date | string; student_status: string; case_stage: string; case_workflow_status: string;
  current_assignment_id: string | null; current_assignment_user_id: string | null;
  current_assignment_role: TaskAssigneeRole | null; current_assignment_status: string | null;
  is_overdue: boolean;
  assignee_display_name?: string | null;
}
interface RuleRow extends Record<string, unknown> { from_state: TaskState; to_state: TaskState; actor_kind: "assignee" | "approver" | "owner"; allowed_actor_roles: TaskActorRole[]; requires_reason: boolean; requires_different_actor: boolean }
interface ActorRow extends Record<string, unknown> { role: string }
interface CaseRow extends Record<string, unknown> {
  id: string;
  primary_user_id: string;
  primary_role: string;
  stage: string;
  workflow_status: string;
  student_status: string;
  business_category: K12BusinessCategory | null;
}
interface TaskLocationRow extends Record<string, unknown> { service_case_id: string }
interface AssigneeRow extends Record<string, unknown> { id: string; user_id: string; role: TaskAssigneeRole; display_name?: string | null }

export interface TaskRepositoryTestHooks { readonly failBeforeCommit?: (operation: "create" | "transition" | "revoke_assignment") => void }

export class PostgresqlTaskWorkspaceRepository implements TaskWorkspaceRepository {
  private readonly runner: TenantTransactionRunner;
  private readonly hooks: TaskRepositoryTestHooks;
  constructor(runner: TenantTransactionRunner, hooks: TaskRepositoryTestHooks = {}) {
    this.runner = runner; this.hooks = hooks;
  }

  list(input: Parameters<TaskWorkspaceRepository["list"]>[0]): Promise<TaskCollectionView> {
    return this.run(input, async (tx, input) => {
      await assertActor(tx, input);
      if (isTaskOnly(input) && input.caseId !== null) forbidden();
      const rows = await selectVisibleTasks(tx, input, input.caseId, null, false);
      const rules = await loadApprovedRules(tx);
      return Object.freeze({ audience: isTaskOnly(input) ? "assigned_task" : "case_workspace",
        tasks: Object.freeze(rows.map((row) => view(row, input, rules))) });
    });
  }

  detail(input: Parameters<TaskWorkspaceRepository["detail"]>[0]): Promise<TaskDetailView | null> {
    return this.run(input, async (tx, input) => {
      await assertActor(tx, input); const rows = await selectVisibleTasks(tx, input, null, input.taskId, false);
      const row = rows[0]; if (!row) return null; const rules = await loadApprovedRules(tx);
      const completionHistory = row.task_kind === "manual"
        ? (await tx.query<{ reason: string | null; created_at: Date | string }>(
          `SELECT reason,created_at FROM tasks_task_transition_receipts
           WHERE task_id=$1 AND organization_id=$2 AND to_state='completed' ORDER BY created_at,id`,
          [row.id,input.organizationId])).rows.map(receipt => ({
            note: receipt.reason, completedAt: new Date(receipt.created_at).toISOString(),
          }))
        : undefined;
      return Object.freeze({ audience: isTaskOnly(input) ? "assigned_task" : "case_workspace",
        task: { ...view(row, input, rules), ...(completionHistory === undefined ? {} : { completionHistory }) } });
    });
  }

  options(input: Parameters<TaskWorkspaceRepository["options"]>[0]): Promise<TaskOptionsView | null> {
    return this.run(input, async (tx, input) => {
      await assertActor(tx, input); if (isTaskOnly(input)) forbidden();
      const serviceCase = await lockCase(tx, input, input.caseId, false); if (!serviceCase) return null;
      if (!isWritableCase(serviceCase) || !canCreateForCase(serviceCase, input)) return null;
      const result = await tx.query<AssigneeRow>(`SELECT binding.id,binding.user_id,binding.role,profile.display_name
        FROM access_role_bindings AS binding
        JOIN access_organization_memberships AS membership ON membership.id=binding.membership_id
          AND membership.organization_id=binding.organization_id AND membership.user_id=binding.user_id
        JOIN identity_users AS actor ON actor.id=binding.user_id
        LEFT JOIN access_employee_profiles profile ON profile.membership_id=membership.id
          AND profile.organization_id=membership.organization_id
        WHERE (($1::boolean AND binding.role='l3' AND EXISTS (
            SELECT 1 FROM access_trial_members t WHERE t.user_id=binding.user_id AND t.organization_id=binding.organization_id
              AND t.level='l3' AND t.status='active')) OR (NOT $1::boolean AND binding.role IN ('advisor','contractor')))
          AND binding.status='active'
          AND membership.status='active' AND actor.status='active'
        ORDER BY binding.role,
          RIGHT(binding.id::text,8),binding.user_id LIMIT 100`,[!!input.trialPrincipal]);
      return Object.freeze({ assignees: Object.freeze(
        result.rows.map(assigneeView).sort(compareAssigneeViews),
      ) });
    });
  }

  create(input: Parameters<TaskWorkspaceRepository["create"]>[0]): Promise<TaskAcknowledgement> {
    return this.run(input, async (tx, input) => {
      const replay = await claimReceipt(tx, input, CREATE_OPERATION);
      const serviceCase = await lockCase(tx, input, input.caseId, true);
      if (!serviceCase || !isReadableCreateCase(serviceCase)) notFound();
      await assertActor(tx, input);
      if (!canCreateForCase(serviceCase, input)) notFound();
      if (replay) return replay;
      if (serviceCase.workflow_status !== "active") conflict();
      await assertApprovedPolicy(tx);
      const assignee = await lockAssignee(tx, input.assigneeUserId,input,serviceCase); if (!assignee) notFound();
      await tx.query(`INSERT INTO tasks_tasks
        (id,organization_id,service_case_id,title,task_brief,due_at,state,assignee_user_id,
         assignee_role,assignee_redaction_profile,owner_user_id,record_version)
        VALUES ($1,$2,$3,$4,$5,$6,'assigned',$7,$8,$9,$10,1)`,
      [input.taskId,input.organizationId,input.caseId,input.title,input.taskBrief,input.dueAt,
        assignee.user_id,assignee.role,["contractor","l3"].includes(assignee.role) ? "task_only" : null,serviceCase.primary_user_id]);
      await tx.query(`INSERT INTO tasks_task_assignments
        (id,organization_id,task_id,assignee_user_id,assignee_role,redaction_profile,assigned_by_user_id,status,reason)
        VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,'assigned','initial_assignment')`,
      [input.organizationId,input.taskId,assignee.user_id,assignee.role,
        ["contractor","l3"].includes(assignee.role) ? "task_only" : null,input.actorUserId]);
      const result = Object.freeze({ id: input.taskId, recordVersion: 1 });
      await appendAtomicMutationEffects(tx, input.effects); this.hooks.failBeforeCommit?.("create");
      await completeReceipt(tx, input, CREATE_OPERATION, result); return result;
    });
  }

  revokeCompletedAssignment(input:Parameters<TaskWorkspaceRepository["revokeCompletedAssignment"]>[0]):Promise<TaskAcknowledgement> {
    return this.run(input,async(tx,input)=>{
      const operation="tasks.revoke_assignment";
      const replay=await claimReceipt(tx,input,operation);
      const caseId=await locateTaskCase(tx,input.taskId);
      if (!caseId) notFound();
      const serviceCase=await lockCase(tx,input,caseId,true);
      await assertActor(tx,input);
      if (!input.trialPrincipal || !serviceCase || !canCreateForCase(serviceCase,input)) forbidden();
      const task=(await selectVisibleTasks(tx,input,null,input.taskId,true))[0];
      if (!task) notFound();
      if (replay) return replay;
      if (version(task.record_version)!==input.expectedRecordVersion) stale();
      if (task.state!=="completed" || task.current_assignment_id!==input.assignmentId || task.current_assignment_role!=="l3") conflict();
      const assignment=await tx.query(`UPDATE tasks_task_assignments SET status='removed',ended_at=GREATEST(clock_timestamp(),updated_at),
        ended_by_user_id=$3,end_reason=$4,record_version=record_version+1,updated_at=GREATEST(clock_timestamp(),updated_at)
        WHERE id=$1 AND task_id=$2 AND ended_at IS NULL AND assignee_role='l3'`,[input.assignmentId,input.taskId,input.actorUserId,input.reason]);
      if (assignment.rowCount!==1) conflict();
      const updated=await tx.query(`UPDATE tasks_tasks SET record_version=record_version+1,updated_at=GREATEST(clock_timestamp(),updated_at)
        WHERE id=$1 AND record_version=$2 AND state='completed'`,[input.taskId,input.expectedRecordVersion]);
      if (updated.rowCount!==1) stale();
      await appendAtomicMutationEffects(tx,input.effects);
      this.hooks.failBeforeCommit?.("revoke_assignment");
      const result=Object.freeze({id:input.taskId,recordVersion:input.expectedRecordVersion+1});
      await completeReceipt(tx,input,operation,result);
      return result;
    });
  }

  transition(input: Parameters<TaskWorkspaceRepository["transition"]>[0]): Promise<TaskAcknowledgement> {
    return this.run(input, async (tx, input) => {
      const replay = await claimReceipt(tx, input, TRANSITION_OPERATION);
      const caseId = await locateTaskCase(tx, input.taskId);
      if (!caseId) notFound();
      const serviceCase = await lockCase(tx, input, caseId, true);
      if (!serviceCase) notFound();
      await assertActor(tx, input);
      const rows = await selectVisibleTasks(tx, input, null, input.taskId, true); const task = rows[0];
      if (!task || !isWritableTask(task)) notFound();
      // Automatic P3 tasks have their own evidence-bearing transition boundary.
      // The legacy workspace route may only transition explicitly manual tasks.
      if (task.task_kind !== "manual") forbidden();
      await lockTaskAssignments(tx, task.id);
      if (replay) return replay;
      if (serviceCase.workflow_status !== "active") conflict();
      if (version(task.record_version) !== input.expectedRecordVersion) stale();
      const rules = await loadApprovedRules(tx, true); const rule = rules.find((candidate) =>
        candidate.from === task.state && candidate.to === input.to && canActorUseRule(candidate, task, input));
      if (!rule) conflict();
      if ((rule.requiresReason || requiresManualCompletionNote(task.task_kind, input.to)) && !hasManualCompletionNote(input.reason)) invalid();
      let nextAssignee: AssigneeRow | null = null;
      if (input.to === "assigned") { nextAssignee = input.nextAssigneeUserId ? await lockAssignee(tx, input.nextAssigneeUserId,input,serviceCase) : null;
        if (!nextAssignee) notFound(); }
      await tx.query(`INSERT INTO tasks_task_transition_receipts
        (id,organization_id,task_id,from_state,to_state,actor_user_id,actor_role,
         expected_record_version,result_record_version,reason,completion_record_json)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
      [input.receiptId,input.organizationId,input.taskId,task.state,input.to,input.actorUserId,
        input.actorRole,input.expectedRecordVersion,input.expectedRecordVersion+1,input.reason || null,
        input.to === "completed" ? JSON.stringify({ kind: "manual", reason: input.reason || null }) : null]);
      const updated = await tx.query(`UPDATE tasks_tasks SET state=$2,
        assignee_user_id=COALESCE($3,assignee_user_id),
        assignee_role=COALESCE($4,assignee_role),
        assignee_redaction_profile=CASE WHEN $3::uuid IS NULL THEN assignee_redaction_profile
          WHEN $4 IN ('contractor','l3') THEN 'task_only' ELSE NULL END,
        approver_user_id=CASE WHEN $2='approved' THEN $5 ELSE approver_user_id END,
        owner_user_id=$9,
        last_transition_actor_user_id=$5,last_transition_receipt_id=$6,last_transition_reason=$7,
        record_version=record_version+1,updated_at=transaction_timestamp()
        WHERE id=$1 AND record_version=$8`,
      [input.taskId,input.to,nextAssignee?.user_id ?? null,nextAssignee?.role ?? null,
        input.actorUserId,input.receiptId,input.reason || null,input.expectedRecordVersion,task.primary_user_id]);
      if (updated.rowCount !== 1) stale();
      if (input.trialPrincipal && task.current_assignment_id) {
        if (input.to === "accepted") {
          await tx.query(`UPDATE tasks_task_assignments SET status='accepted',accepted_at=clock_timestamp(),
            record_version=record_version+1,updated_at=clock_timestamp() WHERE id=$1`,[task.current_assignment_id]);
        } else if (["awaiting_reassignment","cancelled","assigned"].includes(input.to)) {
          const status = input.to === "cancelled" ? "cancelled" : input.to === "assigned" ? "reassigned"
            : task.assignee_user_id === input.actorUserId ? "rejected" : "removed";
          await tx.query(`UPDATE tasks_task_assignments SET status=$2,ended_at=clock_timestamp(),
            ended_by_user_id=$3,end_reason=$4,record_version=record_version+1,updated_at=clock_timestamp() WHERE id=$1`,
          [task.current_assignment_id,status,input.actorUserId,input.reason]);
        }
      }
      if (nextAssignee) await tx.query(`INSERT INTO tasks_task_assignments
        (id,organization_id,task_id,assignee_user_id,assignee_role,redaction_profile,assigned_by_user_id,status,reason)
        VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,$6,'reassigned',$7)`,
      [input.organizationId,input.taskId,nextAssignee.user_id,nextAssignee.role,
        ["contractor","l3"].includes(nextAssignee.role) ? "task_only" : null,input.actorUserId,input.reason]);
      const result = Object.freeze({ id: input.taskId, recordVersion: input.expectedRecordVersion + 1 });
      await appendAtomicMutationEffects(tx, input.effects); this.hooks.failBeforeCommit?.("transition");
      await completeReceipt(tx, input, TRANSITION_OPERATION, result); return result;
    });
  }

  private run<T, Input extends TaskActorContext>(input: Input, operation: (tx: Db, actor: Input) => Promise<T>): Promise<T> {
    return this.runner.run({ organizationId: input.organizationId, actorUserId: input.actorUserId }, async (tenantTx) => {
      try {
        const tx = adapt(tenantTx);
        const principal = await loadTrialPrincipal(tx,{ organizationId:input.organizationId,userId:input.actorUserId,lock:true });
        if (principal && (!principal.active || principal.level !== input.actorRole)) forbidden();
        if (!principal && ["l1","l2","l3"].includes(input.actorRole)) forbidden();
        return await operation(tx,{ ...input,trialPrincipal:principal ?? undefined });
      } catch (cause) {
        if (isTaskWorkspaceError(cause)) throw cause;
        const constraint = postgresConstraint(cause);
        if (constraint === "tasks_transition_receipt_version_check") stale();
        if (constraint?.startsWith("tasks_policy_")) policyUnavailable();
        throw new TaskWorkspaceError("TASK_UNAVAILABLE");
      }
    });
  }
}

async function assertActor(tx: Db, input: TaskActorContext): Promise<void> {
  const result = await tx.query<ActorRow>(`SELECT binding.role FROM identity_users AS actor
    JOIN access_organization_memberships AS membership ON membership.user_id=actor.id AND membership.status='active'
    JOIN access_role_bindings AS binding ON binding.membership_id=membership.id
      AND binding.user_id=actor.id AND binding.status='active'
    JOIN access_organizations AS organization ON organization.id=membership.organization_id AND organization.status='active'
    WHERE actor.id=$1 AND actor.status='active' AND binding.role=$2 FOR SHARE OF actor,membership,binding,organization`,
  [input.actorUserId,input.actorRole]); if (result.rowCount !== 1) forbidden();
}
async function lockCase(tx: Db, input: TaskActorContext, caseId: string, update: boolean): Promise<CaseRow | null> {
  const result = await tx.query<CaseRow>(`SELECT service_case.id,service_case.primary_user_id,service_case.primary_role,
      service_case.stage,service_case.workflow_status,service_case.business_category,student.status AS student_status
    FROM cases_service_cases AS service_case
    JOIN crm_students AS student ON student.id=service_case.student_id AND student.organization_id=service_case.organization_id
    WHERE service_case.id=$1 ${update
      ? "FOR UPDATE OF service_case FOR SHARE OF student"
      : "FOR SHARE OF service_case,student"}`, [caseId]);
  return result.rows[0] ?? null;
}
async function locateTaskCase(tx: Db, taskId: string): Promise<string | null> {
  const result = await tx.query<TaskLocationRow>(
    "SELECT service_case_id FROM tasks_tasks WHERE id=$1",
    [taskId],
  );
  return result.rows[0]?.service_case_id ?? null;
}
async function selectVisibleTasks(tx: Db, input: TaskActorContext, caseId: string | null, taskId: string | null, update: boolean): Promise<readonly TaskRow[]> {
  const result = await tx.query<TaskRow>(`SELECT task.id,task.service_case_id,service_case.case_number,task.title,
      assignee_profile.display_name AS assignee_display_name,
      task.school_target_id,task.task_kind,task.task_brief,task.due_at,task.state,task.assignee_user_id,task.assignee_role,
      task.assignee_redaction_profile,COALESCE(assignee_binding.id,task.assignee_user_id) AS assignee_binding_id,task.owner_user_id,
      service_case.primary_user_id,service_case.primary_role,task.record_version,task.updated_at,
      student.status AS student_status,service_case.stage AS case_stage,service_case.workflow_status AS case_workflow_status,
      (task.due_at < transaction_timestamp() AND task.state NOT IN ('completed','cancelled','rejected')) AS is_overdue,
      current_assignment.id AS current_assignment_id,
      current_assignment.assignee_user_id AS current_assignment_user_id,
      current_assignment.assignee_role AS current_assignment_role,
      current_assignment.status AS current_assignment_status
    FROM tasks_tasks AS task JOIN cases_service_cases AS service_case ON service_case.id=task.service_case_id
    JOIN crm_students AS student ON student.id=service_case.student_id AND student.organization_id=service_case.organization_id
    LEFT JOIN access_role_bindings AS assignee_binding ON assignee_binding.user_id=task.assignee_user_id
      AND assignee_binding.organization_id=task.organization_id AND assignee_binding.role=task.assignee_role
      AND assignee_binding.status='active'
    LEFT JOIN access_employee_profiles assignee_profile
      ON assignee_profile.membership_id=assignee_binding.membership_id
      AND assignee_profile.organization_id=task.organization_id
    LEFT JOIN LATERAL (
      SELECT assignment.id,assignment.assignee_user_id,assignment.assignee_role,assignment.status
        FROM tasks_task_assignments AS assignment
       WHERE assignment.organization_id=task.organization_id
         AND assignment.task_id=task.id AND assignment.ended_at IS NULL
       ORDER BY assignment.created_at DESC,assignment.id DESC LIMIT 1
    ) AS current_assignment ON true
    WHERE ($1::uuid IS NULL OR task.service_case_id=$1) AND ($2::uuid IS NULL OR task.id=$2)
      AND (CASE WHEN $5::boolean THEN
        service_case.business_category IN ('international_school','local_school') AND (
          $3 IN ('founder','l1') OR ($3='l2' AND service_case.business_category=ANY($6::text[]))
          OR ($3='l3' AND task.assignee_user_id=$4 AND task.assignee_role='l3'
            AND task.assignee_redaction_profile='task_only' AND task.state IN ('assigned','accepted','completed')
            AND student.status='active' AND current_assignment.assignee_user_id=$4
            AND current_assignment.assignee_role='l3' AND current_assignment.status IN ('assigned','accepted','reassigned')))
        ELSE (assignee_binding.id IS NOT NULL AND ($3='founder' OR ($3='advisor' AND (task.assignee_user_id=$4 OR service_case.primary_user_id=$4))
        OR ($3='contractor' AND task.assignee_user_id=$4 AND task.assignee_role='contractor'
          AND task.assignee_redaction_profile='task_only'
          AND task.state NOT IN ('completed','cancelled','rejected')
          AND service_case.stage <> 'closed'
          AND student.status = 'active'
          AND EXISTS (SELECT 1 FROM tasks_task_assignments current_assignment
            WHERE current_assignment.task_id=task.id
              AND current_assignment.organization_id=task.organization_id
              AND current_assignment.assignee_user_id=$4
              AND current_assignment.assignee_role='contractor'
              AND current_assignment.redaction_profile='task_only'
              AND current_assignment.status IN ('assigned','accepted','reassigned')
              AND current_assignment.id = (SELECT latest_assignment.id
                FROM tasks_task_assignments latest_assignment
                WHERE latest_assignment.task_id=task.id
                  AND latest_assignment.organization_id=task.organization_id
                ORDER BY latest_assignment.created_at DESC,latest_assignment.id DESC
                LIMIT 1))))) END)
    ORDER BY task.updated_at DESC,task.id ${update ? "FOR UPDATE OF task" : ""}`,
  [caseId,taskId,input.actorRole,input.actorUserId,!!input.trialPrincipal,input.trialPrincipal?.categories ?? []]); return result.rows;
}
async function lockTaskAssignments(tx: Db, taskId: string): Promise<void> {
  await tx.query(
    `SELECT assignment.id
       FROM tasks_task_assignments AS assignment
      WHERE assignment.task_id=$1
      ORDER BY assignment.created_at,assignment.id
      FOR UPDATE OF assignment`,
    [taskId],
  );
}
async function lockAssignee(tx: Db, userId: string, actor: TaskActorContext, serviceCase: CaseRow): Promise<AssigneeRow | null> {
  if (actor.trialPrincipal) {
    const recipient = await loadTrialPrincipal(tx,{ organizationId:actor.organizationId,userId,lock:true });
    if (!recipient || !evaluateTrialTaskAssignment({ actor:actor.trialPrincipal,recipient,resource:{
      organizationId:actor.organizationId,category:serviceCase.business_category,
    } }).allowed) return null;
    const selected = await tx.query<AssigneeRow>(`SELECT id,user_id,role FROM access_role_bindings
      WHERE organization_id=$1 AND user_id=$2 AND role='l3' AND status='active' FOR SHARE`,[actor.organizationId,userId]);
    return selected.rows.length === 1 ? selected.rows[0]! : null;
  }
  const result = await tx.query<AssigneeRow>(`SELECT binding.id,binding.user_id,binding.role
    FROM access_role_bindings AS binding JOIN access_organization_memberships AS membership
      ON membership.id=binding.membership_id AND membership.status='active'
    JOIN identity_users AS actor ON actor.id=binding.user_id AND actor.status='active'
    WHERE binding.user_id=$1 AND binding.role IN ('advisor','contractor') AND binding.status='active'
    FOR SHARE OF binding,membership,actor`, [userId]); return result.rows[0] ?? null;
}
async function loadApprovedRules(tx: Db, lock = false): Promise<readonly TaskTransitionRule[]> {
  const policy = await tx.query<{ id: string; initial_state: TaskState }>(`SELECT id,initial_state FROM tasks_transition_policies
    WHERE status='approved' ${lock ? "FOR SHARE" : ""}`); const selected = policy.rows[0];
  if (!selected || selected.initial_state !== RELEASE_1_TASK_INITIAL_STATE) policyUnavailable();
  const rows = await tx.query<RuleRow>(`SELECT from_state,to_state,actor_kind,allowed_actor_roles,
    requires_reason,requires_different_actor FROM tasks_transition_rules WHERE policy_id=$1
    ORDER BY from_state,to_state`, [selected.id]);
  const rules = rows.rows.map((row) => Object.freeze({ from: row.from_state,to: row.to_state,
    actorKind: row.actor_kind,allowedActorRoles: Object.freeze([...row.allowed_actor_roles]),
    requiresReason: row.requires_reason,requiresDifferentActor: row.requires_different_actor }));
  if (!hasRelease1TaskPolicyContent({ initialState: selected.initial_state, rules })) policyUnavailable(); return rules;
}
async function assertApprovedPolicy(tx: Db): Promise<void> { await loadApprovedRules(tx, true); }
function isWritableCase(row: CaseRow): boolean {
  return isReadableCreateCase(row) && row.workflow_status === "active";
}
function canCreateForCase(row: CaseRow, actor: TaskActorContext): boolean {
  if (actor.trialPrincipal) return evaluateTrialAccess(actor.trialPrincipal,"task.assign",{
    organizationId:actor.organizationId,category:row.business_category,
  }).allowed;
  return actor.actorRole === "founder" ||
    (actor.actorRole === "advisor" && row.primary_role === "advisor" &&
      row.primary_user_id === actor.actorUserId);
}
function isReadableCreateCase(row: CaseRow): boolean {
  return row.stage !== "closed" && row.student_status === "active";
}
function isWritableTask(row: TaskRow): boolean { return row.case_stage !== "closed" && row.student_status === "active"; }
function view(row: TaskRow, actor: TaskActorContext, rules: readonly TaskTransitionRule[]): TaskView {
  const transitionsByState = new Map<TaskState, AvailableTaskTransitionView>();
  const writable=row.case_workflow_status === "active" && isWritableTask(row);
  for (const rule of rules) {
    if (!writable || rule.from !== row.state || !canActorUseRule(rule, row, actor)) continue;
    if (!transitionsByState.has(rule.to)) {
      transitionsByState.set(rule.to, Object.freeze({
        to: rule.to,
        requiresReason: rule.requiresReason || requiresManualCompletionNote(row.task_kind, rule.to),
        requiresAssignee: rule.to === "assigned",
      }));
    }
  }
  const transitions = [...transitionsByState.values()];
  const currentAssignment = row.current_assignment_id ? Object.freeze({
    id: row.current_assignment_id,
    assigneeUserId: row.current_assignment_user_id ?? row.assignee_user_id,
    assigneeLabel: assigneeView({ id: row.assignee_binding_id, user_id: row.assignee_user_id, role: row.assignee_role, display_name: row.assignee_display_name }).label,
    assigneeRole: row.current_assignment_role ?? row.assignee_role,
    status: row.current_assignment_status ?? "assigned",
  }) : null;
  const contractorCanOperate = actor.actorRole === "contractor" &&
    currentAssignment?.assigneeUserId === actor.actorUserId &&
    ["application_prepare_submit", "interview_support", "manual"].includes(row.task_kind);
  const trialManager=!!actor.trialPrincipal && ["founder","l1","l2"].includes(actor.actorRole);
  const allowedActions = !writable || (actor.actorRole === "contractor" && !contractorCanOperate)
    ? Object.freeze([]) : Object.freeze([
    ...(row.state === "assigned" && currentAssignment?.assigneeUserId === actor.actorUserId ? ["accept", "reject"] as const : []),
    ...(row.state === "accepted" && currentAssignment?.assigneeUserId === actor.actorUserId ? ["complete"] as const : []),
    ...(trialManager && ["assigned","accepted","awaiting_reassignment"].includes(row.state) ? ["reassign"] as const : []),
    ...(!trialManager && actor.actorRole === "advisor" && row.state === "assigned" && currentAssignment === null &&
        row.task_kind === "application_prepare_submit" && row.primary_user_id === actor.actorUserId ? ["reassign"] as const : []),
    ...((trialManager ? currentAssignment!==null : row.primary_user_id === actor.actorUserId) && !["completed", "cancelled", "rejected"].includes(row.state) ? ["cancel"] as const : []),
  ]);
  const permittedActions=trialManager && row.state==="completed" && currentAssignment?.assigneeRole==="l3"
    ? Object.freeze(["revoke_access"] as const) : allowedActions;
  const base = { id: row.id,title: row.title,taskBrief: row.task_brief,dueAt: new Date(row.due_at).toISOString(),
    state: row.state,recordVersion: version(row.record_version),updatedAt: new Date(row.updated_at).toISOString(),
    availableTransitions: Object.freeze(transitions), taskKind: row.task_kind,
    schoolTargetId: row.school_target_id ?? null, isOverdue: row.is_overdue === true,
    currentAssignment, allowedActions:permittedActions };
  if (isTaskOnly(actor)) return Object.freeze(base);
  return Object.freeze({ ...base,caseId: row.service_case_id,caseNumber: row.case_number,
    assignee: assigneeView({ id: row.assignee_binding_id,user_id: row.assignee_user_id,role: row.assignee_role, display_name: row.assignee_display_name }) });
}

function canActorUseRule(
  rule: TaskTransitionRule,
  task: TaskRow,
  actor: TaskActorContext,
): boolean {
  if (actor.trialPrincipal) {
    if (actor.actorRole === "l3") return rule.actorKind === "assignee" && task.assignee_user_id === actor.actorUserId
      && task.current_assignment_user_id === actor.actorUserId && task.current_assignment_id !== null;
    return ["founder","l1","l2"].includes(actor.actorRole) && (rule.actorKind === "owner" || rule.actorKind === "assignee");
  }
  if (!rule.allowedActorRoles.includes(actor.actorRole)) return false;
  if (rule.actorKind === "assignee") return task.assignee_user_id === actor.actorUserId;
  if (rule.actorKind === "owner") return task.primary_user_id === actor.actorUserId;
  return actor.actorRole === "founder" && task.assignee_user_id !== actor.actorUserId;
}
function isTaskOnly(actor: TaskActorContext): boolean { return actor.actorRole === "contractor" || actor.actorRole === "l3"; }
function assigneeView(row: AssigneeRow) { return Object.freeze({ id: row.user_id,role: row.role,
  label: row.display_name?.trim() || `${row.role === "advisor" ? "Advisor" : row.role === "contractor" ? "Contractor" : row.role.toUpperCase()} · ${row.id.slice(-8)}` }); }
function compareAssigneeViews(left: TaskAssigneeView, right: TaskAssigneeView) {
  return left.role.localeCompare(right.role) ||
    left.label.localeCompare(right.label) ||
    left.id.localeCompare(right.id);
}
async function claimReceipt(tx: Db, input: TaskActorContext & { idempotencyKey: string; requestHash: string }, operation: string) {
  const inserted = await tx.query(`INSERT INTO shared_idempotency_records
    (id,organization_id,actor_user_id,operation,idempotency_key,request_hash,state)
    VALUES (gen_random_uuid(),$1,$2,$3,$4,$5,'in_progress')
    ON CONFLICT (organization_id,actor_user_id,operation,idempotency_key) DO NOTHING RETURNING id`,
  [input.organizationId,input.actorUserId,operation,input.idempotencyKey,input.requestHash]);
  const selected = await tx.query<ReceiptRow>(`SELECT request_hash,state,result_reference,response_hash
    FROM shared_idempotency_records WHERE organization_id=$1 AND actor_user_id=$2 AND operation=$3
      AND idempotency_key=$4 FOR UPDATE`, [input.organizationId,input.actorUserId,operation,input.idempotencyKey]);
  if (inserted.rowCount === 1) return null; const row=selected.rows[0];
  if (!row || row.request_hash!==input.requestHash || row.state!=="completed" || !row.result_reference || !row.response_hash) conflict();
  const result=parseReference(row.result_reference); if(row.response_hash!==hashAck(result)) unavailable(); return result;
}
async function completeReceipt(tx: Db,input: TaskActorContext & { idempotencyKey:string;requestHash:string },operation:string,result:TaskAcknowledgement){
  const completed=await tx.query(`UPDATE shared_idempotency_records SET state='completed',result_reference=$5,
    response_hash=$6,record_version=record_version+1,updated_at=transaction_timestamp()
    WHERE organization_id=$1 AND actor_user_id=$2 AND operation=$3 AND idempotency_key=$4
      AND request_hash=$7 AND state='in_progress'`,[input.organizationId,input.actorUserId,operation,input.idempotencyKey,
      `${result.id}:${result.recordVersion}`,hashAck(result),input.requestHash]); if(completed.rowCount!==1) unavailable(); }
function parseReference(value:string):TaskAcknowledgement{const match=REFERENCE.exec(value);if(!match)unavailable();return Object.freeze({id:match[1]!,recordVersion:version(match[2]!)});}
function hashAck(value:TaskAcknowledgement){return hashRequestPayload({id:value.id,record_version:value.recordVersion});}
function version(value:number|string){const parsed=typeof value==="number"?value:Number(value);if(!Number.isSafeInteger(parsed)||parsed<1)unavailable();return parsed;}
function postgresConstraint(value:unknown){if(!value||typeof value!=="object")return null;const error=value as{code?:unknown;constraint?:unknown};return typeof error.code==="string"&&typeof error.constraint==="string"?error.constraint:null;}
function forbidden():never{throw new TaskWorkspaceError("TASK_FORBIDDEN");} function notFound():never{throw new TaskWorkspaceError("TASK_NOT_FOUND");}
function invalid():never{throw new TaskWorkspaceError("TASK_INVALID");}
function stale():never{throw new TaskWorkspaceError("TASK_STALE_VERSION");} function conflict():never{throw new TaskWorkspaceError("TASK_CONFLICT");}
function policyUnavailable():never{throw new TaskWorkspaceError("TASK_POLICY_UNAVAILABLE");} function unavailable():never{throw new TaskWorkspaceError("TASK_UNAVAILABLE");}
interface Db{query<Row extends Record<string,unknown>=Record<string,unknown>>(text:string,values?:readonly unknown[]):Promise<{rows:readonly Row[];rowCount:number}>}
function adapt(tx:TenantTransaction):Db{return Object.freeze({async query<Row extends Record<string,unknown>>(text:string,values?:readonly unknown[]){const result=await tx.query<Row>({text,values});return{rows:result.rows,rowCount:result.rowCount??result.rows.length};}});}

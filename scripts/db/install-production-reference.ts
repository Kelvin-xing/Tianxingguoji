import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { RELEASE_1_TASK_INITIAL_STATE, RELEASE_1_TASK_TRANSITION_RULES } from "../../modules/tasks/public.ts";
import { loadSchemaModules, seedManifest } from "./k12-reference.ts";
import { createOneRoleBaselineClientConfig, readOneRoleBaselineTarget } from "./run-one-role-baseline.ts";

export async function installProductionReference(env: NodeJS.ProcessEnv, kind: "assessment" | "tasks" = "assessment") {
  if (env.APP_ENV !== "production") throw new Error("Production database target required");
  const target = readOneRoleBaselineTarget(env);
  const founder = env.REFERENCE_APPROVER_USER_ID;
  const requester = env.REFERENCE_REQUESTER_USER_ID;
  if (!founder || (kind === "tasks" && (!requester || founder === requester))) throw new Error("Distinct approver and requester required");
  const modules = await loadSchemaModules();
  const client = new Client(createOneRoleBaselineClientConfig(target));
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(95174012)");
    const org = await client.query("SELECT id FROM access_organizations WHERE status='active'");
    if (org.rowCount !== 1) throw new Error("An active organization is required");
    const organization = org.rows[0].id;
    await client.query("SELECT set_config('app.organization_id',$1,true),set_config('app.actor_user_id',$2,true)", [organization, founder]);
    if (kind === "assessment") {
      await seedManifest(client, modules, founder);
    } else {
      const existing = await client.query("SELECT id FROM tasks_transition_policies WHERE organization_id=$1 AND status='approved'", [organization]);
      if (!existing.rowCount) {
        const policy = randomUUID();
        await client.query(`INSERT INTO tasks_transition_policies
          (id,organization_id,version,status,requested_by_user_id,initial_state)
          VALUES ($1,$2,1,'candidate',$3,$4)`, [policy,organization,requester,RELEASE_1_TASK_INITIAL_STATE]);
        for (const rule of RELEASE_1_TASK_TRANSITION_RULES) {
          await client.query(`INSERT INTO tasks_transition_rules
            (organization_id,policy_id,from_state,to_state,actor_kind,allowed_actor_roles,requires_reason,requires_different_actor)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [organization,policy,rule.from,rule.to,rule.actorKind,[...rule.allowedActorRoles],rule.requiresReason,rule.requiresDifferentActor]);
        }
        await client.query(`UPDATE tasks_transition_policies SET status='approved',approval_decision_id='OD-06',
          approval_decision_status='resolved',approved_by_user_id=$2,approved_role='founder',
          approved_at=transaction_timestamp(),updated_at=transaction_timestamp(),record_version=2 WHERE id=$1`, [policy,founder]);
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  installProductionReference(process.env, process.argv[2] === "tasks" ? "tasks" : "assessment").catch(() => {
    console.error("Reference installation failed; verify database, active identities and approval records.");
    process.exitCode = 1;
  });
}

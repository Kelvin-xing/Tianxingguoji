import { resolveRequestAccessContext } from "@/modules/access/server";
import type { IdentitySessionActor } from "@/modules/identity/public";
import { getTaskWorkflowRuntime } from "@/modules/tasks/server";
import { cookies } from "next/headers";

import { SESSION_COOKIE_NAME } from "@/modules/identity/server";
import { getIdentityRuntime, IdentityRuntimeUnavailable } from "@/modules/identity/server";
import { IdentityServiceError } from "@/modules/identity/server";
import {
  CaseDashboardAuthenticationError,
  createCaseDashboardGetHandler,
} from "@/modules/operations/server";
import { getCaseDashboardRuntime } from "@/modules/operations/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const defaultGet = createCaseDashboardGetHandler({
  getSessionSecret: async () => (await cookies()).get(SESSION_COOKIE_NAME)?.value ?? null,
  requireSession: async (cookieSecret) => {
    try {
      const actor = await getIdentityRuntime().service.requireSession({
        cookieSecret,
        sensitiveAction: false,
      });
      const access = await resolveRequestAccessContext({ cookieSecret });
      return access.trialPrincipal ? { ...actor, role: access.roles[0]!, roles: access.roles,
        workspaceCapabilities: access.workspaceCapabilities, trialPrincipal: access.trialPrincipal } : actor;
    } catch (error) {
      if (error instanceof IdentityServiceError) throw new CaseDashboardAuthenticationError();
      if (error instanceof IdentityRuntimeUnavailable) throw error;
      throw error;
    }
  },
  getDashboardService: () => ({
    getDashboard: async ({ actor }) => {
      const dashboard = await getCaseDashboardRuntime().service.getDashboard({ actor });
      if (!actor.trialPrincipal) return dashboard;
      // The task module remains the authority for current assignments and category scope.
      const collection = await getTaskWorkflowRuntime().service.list(actor as IdentitySessionActor, null);
      return { ...dashboard, audience: collection.audience,
        visible_tasks: collection.tasks.map(task => ({
          id: task.id, title: task.title, due_at: task.dueAt, state: task.state,
          assignee_label: "assignee" in task ? task.assignee.label : task.currentAssignment?.assigneeLabel ?? null,
        })),
      };
    },
  }),
});

export async function GET(request: Request): Promise<Response> {
  return defaultGet(request);
}

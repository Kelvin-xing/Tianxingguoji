import { requireApiRequestAccessContext } from "@/app/api/v1/request-access";
import { hasRequestCapability } from "@/modules/access/public";
import { SchoolNotesRepository, parseNoteCommand } from "@/modules/schools/server";
import { createApiError, handleApiRequest } from "@/modules/shared/public";
import { getApplicationTenantRunner, IdempotencyExecutionError } from "@/modules/shared/server";

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export async function handleSchoolNotes(request: Request, schoolId: string, noteId: string | null) {
  return handleApiRequest(request, async context => {
    const access = await requireApiRequestAccessContext();
    if (!hasRequestCapability(access, "school_directory.manage")) throw createApiError("FORBIDDEN");
    if (!uuid.test(schoolId) || (noteId !== null && !uuid.test(noteId))) throw createApiError("NOT_FOUND");
    const actor = {organizationId:access.organizationId, actorUserId:access.userId};
    const repo = new SchoolNotesRepository(getApplicationTenantRunner());
    if (request.method === "GET") return repo.list(actor,schoolId);
    const key = request.headers.get("idempotency-key");
    if (!key || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(key)) throw createApiError("INVALID_REQUEST");
    let body: unknown;
    try { body = await request.json(); } catch { throw createApiError("VALIDATION_FAILED"); }
    try {
      return await repo.write(actor, schoolId, noteId, parseNoteCommand(request.method,body), key, context.requestId);
    } catch (error) {
      if (error instanceof IdempotencyExecutionError) throw createApiError("CONFLICT");
      throw error;
    }
  });
}

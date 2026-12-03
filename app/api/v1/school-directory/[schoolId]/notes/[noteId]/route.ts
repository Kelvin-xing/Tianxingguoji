import { handleSchoolNotes } from "../handle";
export const runtime = "nodejs";
export async function PATCH(request: Request, context: {params: Promise<{schoolId:string;noteId:string}>}) {
  const {schoolId,noteId} = await context.params;
  return handleSchoolNotes(request,schoolId,noteId);
}
export const DELETE = PATCH;

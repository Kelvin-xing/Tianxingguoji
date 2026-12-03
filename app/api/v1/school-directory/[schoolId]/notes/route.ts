import { handleSchoolNotes } from "./handle";
export const runtime = "nodejs";
export async function GET(request: Request, context: {params: Promise<{schoolId:string}>}) {
  return handleSchoolNotes(request,(await context.params).schoolId,null);
}
export const POST = GET;

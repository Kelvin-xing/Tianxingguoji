import { acceptOssTransfer } from "../../../../../../modules/documents/server.ts";

type Context = { params: Promise<{ token: string }> };
async function transfer(request: Request, context: Context) {
  return acceptOssTransfer(request, (await context.params).token);
}
export { transfer as GET, transfer as PUT };

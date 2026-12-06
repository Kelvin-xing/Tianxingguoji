import { requireApiRequestAccessContext } from "../../request-access";
import { hasRequestCapability } from "@/modules/access/public";
import { CrawlerSettingsRepository, parseCrawlerSettings, probeCrawler } from "@/modules/schools/server";
import { createApiError, handleApiRequest } from "@/modules/shared/public";
import { getApplicationTenantRunner, IdempotencyExecutionError } from "@/modules/shared/server";

export function handleCrawlerSettings(request: Request) {
  return handleApiRequest(request, async context => {
    const access=await requireApiRequestAccessContext();
    if(!hasRequestCapability(access,"school_crawler.settings.manage")) throw createApiError("FORBIDDEN");
    const actor={organizationId:access.organizationId,actorUserId:access.userId};
    const repository=new CrawlerSettingsRepository(getApplicationTenantRunner());
    if(request.method==="GET") return repository.list(actor);
    let body:unknown;
    try { body=await request.json(); } catch { throw createApiError("VALIDATION_FAILED"); }
    const input=parseCrawlerSettings(body,request.method==="PUT");
    if(request.method==="POST") return probeCrawler(input.config,await repository.keyForTest(actor,input));
    const key=request.headers.get("idempotency-key");
    if(!key || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(key)) throw createApiError("INVALID_REQUEST");
    try { return await repository.save(actor,input,key,context.requestId); }
    catch(error) {
      if(error instanceof IdempotencyExecutionError) throw createApiError("CONFLICT");
      throw error;
    }
  });
}

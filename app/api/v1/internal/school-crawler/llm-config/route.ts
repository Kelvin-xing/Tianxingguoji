import { CrawlerSettingsRepository, internalCrawlerResponse } from "@/modules/schools/server";
import { readActiveOrganizationId } from "@/modules/identity/server";
import { getApplicationTenantRunner } from "@/modules/shared/server";

export const runtime = "nodejs";

export async function GET(request:Request) {
  return internalCrawlerResponse(request, process.env.CRAWLER_CONFIG_TOKEN, async () => {
    const org = await readActiveOrganizationId();
    if (!org) throw new Error("Active organization unavailable");
    return new CrawlerSettingsRepository(getApplicationTenantRunner()).forWorker(org);
  });
}

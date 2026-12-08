import { readActiveOrganizationId } from '@/modules/identity/server';
import { crawlerTokenMatches, parseCrawlerDirectory, syncCrawlerDirectory } from '@/modules/schools/server';
import { getApplicationTenantRunner } from '@/modules/shared/server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const token = process.env.CRAWLER_CONFIG_TOKEN;
  const headers = {'Cache-Control':'no-store'};
  if (!token || Buffer.byteLength(token) < 32) return new Response(null,{status:404,headers});
  if (!crawlerTokenMatches(token,request.headers.get('authorization'))) return new Response(null,{status:401,headers});
  let batch;
  try {
    batch = parseCrawlerDirectory(await request.json());
  } catch {
    return Response.json({error:'VALIDATION_FAILED'},{status:400,headers});
  }
  try {
    const organizationId = await readActiveOrganizationId();
    if (!organizationId) throw new Error('Missing organization');
    return Response.json(await syncCrawlerDirectory(getApplicationTenantRunner(),organizationId,batch),{headers});
  } catch {
    return Response.json({error:'SERVICE_UNAVAILABLE'},{status:503,headers});
  }
}

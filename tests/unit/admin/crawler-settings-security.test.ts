import assert from "node:assert/strict";
import test from "node:test";
import { AesGcmEmailSecretBox } from "../../../modules/email/server.ts";
import { internalCrawlerResponse, crawlerTokenMatches } from "../../../modules/schools/server.ts";
import { publicAddress,probeCrawler } from "../../../modules/schools/infrastructure/crawler-probe.ts";

test("stored crawler and mail credentials cannot be interchanged",()=>{
  const key=Buffer.alloc(32,42);
  const org="80ac1129-0f21-419f-a353-74f6853a204c";
  const boxes=[new AesGcmEmailSecretBox(key,"v1"),new AesGcmEmailSecretBox(key,"v1","school-crawler-llm")];
  for(const [index,box] of boxes.entries()){
    const secret=box.seal({organizationId:org,plaintext:"synthetic-value"});
    assert.throws(()=>boxes[1-index]!.open({organizationId:org,secret}));
  }
});
test("internal crawler credential rejects wrong, short and unset tokens",()=>{
  const token="a".repeat(32);
  assert.ok(crawlerTokenMatches(token,"Bearer "+token));
  for(const expected of [undefined,"a".repeat(31),token]){
    assert.equal(crawlerTokenMatches(expected,"Bearer incorrect"),false);
  }
});
test("test connection refuses private, link-local, metadata and non-public IPv6 addresses",async()=>{
  for(const address of ["127.0.0.1","169.254.169.254","10.0.0.4","192.168.1.1","100.100.100.200",
    "::1","fc00::42","fe80::1","::ffff:127.0.0.1","2002::1","2001:db8::1"]) assert.equal(publicAddress(address),false,address);
  assert.ok(publicAddress("93.184.216.34"));
  assert.equal((await probeCrawler({base_url:"https://localhost",provider:"openai",model:"fake",timeout_seconds:10,
    enabled:true,review_model:"fake",reasoning_effort:null,max_output_tokens:256,usage_policy:{bootstrap_enabled:false,
    repair_enabled:false,scheduled_crawl_enabled:false,max_repairs_per_run:0,max_bootstraps_per_run:0,min_days_between_repairs:0}},"fake")).code,"UNREACHABLE");
});

test("internal HTTP rejects an incorrect bearer or an unset token before reading configuration",async()=>{
  const request=new Request("http://localhost/internal",{headers:{authorization:"Bearer wrong"}});
  for(const [token,status] of [[undefined,404],["a".repeat(32),401]] as const){
    let reads=0;
    const result=await internalCrawlerResponse(request,token,async()=>{reads++;return null;});
    assert.equal(result.status,status);
    assert.equal(result.headers.get("cache-control"),"no-store");
    assert.equal(reads,0);
    assert.equal(await result.text(),"");
  }
});

import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { performance } from "node:perf_hooks";
import type { parseCrawlerSettings } from "./crawler-settings.ts";

const reserved = new BlockList();
for (const [address,bits] of [
  ["0.0.0.0",8],["10.0.0.0",8],["100.64.0.0",10],["127.0.0.0",8],["169.254.0.0",16],
  ["168.63.129.16",32],["172.16.0.0",12],["192.0.0.0",24],["192.0.2.0",24],["192.88.99.0",24],["192.168.0.0",16],
  ["198.18.0.0",15],["198.51.100.0",24],["203.0.113.0",24],["224.0.0.0",3],
] as const) reserved.addSubnet(address,bits);
const globalV6 = new BlockList();
globalV6.addSubnet("2000::",3,"ipv6");
for (const [address,bits] of [["2001::",23],["2001:db8::",32],["2002::",16],["3fff::",20]] as const) {
  reserved.addSubnet(address,bits,"ipv6");
}
export function publicAddress(address:string) {
  const family=isIP(address);
  if(family===4) return !reserved.check(address);
  return family===6 && globalV6.check(address,"ipv6") && !reserved.check(address,"ipv6");
}
export async function probeCrawler(config:ReturnType<typeof parseCrawlerSettings>["config"],key:string) {
  const start=performance.now();
  const signal=AbortSignal.timeout(Math.min(config.timeout_seconds,20)*1000);
  const reply=(code:string)=>({ok:code==="OK",code,latency_ms:Math.round(performance.now()-start)});
  const openai=config.provider==="openai";
  const initial=new URL(config.base_url.replace(/\/$/,"")+(openai?"/responses":"/messages"));
  const payload=JSON.stringify(openai?{model:config.model,input:"OK",max_output_tokens:16,store:false}:
    {model:config.model,messages:[{role:"user",content:"OK"}],max_tokens:4});
  try {
    let url=initial;
    for(let i=0;i<4;i++) {
      if(url.origin!==initial.origin || url.username || url.password) return reply("UNREACHABLE");
      const host=url.hostname.replace(/^\[|\]$/g,"");
      const addresses=await Promise.race([lookup(host,{all:true}),new Promise<never>((_,reject)=>{
        signal.addEventListener("abort",()=>reject(signal.reason),{once:true});
      })]);
      if(!addresses.length || addresses.some(a=>!publicAddress(a.address))) return reply("UNREACHABLE");
      // Connect only to the address just validated. TLS still verifies the original hostname.
      const response=await new Promise<{status:number;location?:string;body:string}>((resolve,reject)=>{
        const req=request(url,{method:"POST",agent:false,signal,family:addresses[0]!.family,
          lookup:(_name,_options,cb)=>cb(null,addresses[0]!.address,addresses[0]!.family),
          headers:{"content-type":"application/json",...(openai?{authorization:"Bearer "+key}:{"x-api-key":key,"anthropic-version":"2023-06-01"})}},
          res=>{
            const chunks:Buffer[]=[]; let size=0;
            res.on("error",reject);
            res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>65536) res.destroy(new Error("oversize"));else chunks.push(chunk);});
            res.on("end",()=>resolve({status:res.statusCode??0,location:res.headers.location,body:Buffer.concat(chunks).toString()}));
          });
        req.on("error",reject);
        req.end(payload);
      });
      if([301,302,303,307,308].includes(response.status) && response.location) {
        url=new URL(response.location,url);continue;
      }
      if([401,403].includes(response.status)) return reply("AUTH_FAILED");
      let body;
      try { body=JSON.parse(response.body); } catch { return reply("UNEXPECTED_RESPONSE"); }
      if(body?.error?.code==="model_not_found" || body?.error?.type==="not_found_error") return reply("MODEL_NOT_FOUND");
      if(response.status!==200 || !(openai?Array.isArray(body?.output):Array.isArray(body?.content))) return reply("UNEXPECTED_RESPONSE");
      return reply("OK");
    }
  } catch { return reply(signal.aborted?"TIMEOUT":"UNREACHABLE"); }
  return reply("UNREACHABLE");
}

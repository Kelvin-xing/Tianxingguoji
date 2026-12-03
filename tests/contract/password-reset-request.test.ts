import assert from "node:assert/strict";
import test from "node:test";
import { handleResetRequest } from "../../app/api/v1/auth/password-resets/request-handler.ts";
import { passwordTemplateKind } from "../../app/api/v1/email/templates/[kind]/path-kind.ts";

test("public template paths resolve to the contracted mail template kinds", () => {
  for (const [slug, expected] of [["password-reset","password_reset"],["password-changed","password_changed"]]) {
    const url = new URL("/api/v1/email/templates/"+slug,"http://localhost");
    assert.equal(passwordTemplateKind(url.pathname.split("/").at(-1)!),expected);
    assert.equal(passwordTemplateKind(expected),null);
  }
});
test("returns before delivery and never queues oversized or non-form requests", async () => {
  const jobs: (()=>Promise<void>)[] = [];
  let delivered=0;
  const post = (body:string,type:string) => handleResetRequest(new Request("http://localhost/api/v1/auth/password-resets",{
    method:"POST",headers:{"content-type":type},body,
  }),{enabled:()=>true,defer:job=>jobs.push(job),deliver:async()=>{delivered++}});
  for(const [payload,type] of [["email=x","application/json"],["email="+"x".repeat(8192),"application/x-www-form-urlencoded"],["email=a%40example.invalid","application/x-www-form-urlencoded"]]){
    const res=await post(payload,type);
    assert.equal(res.status,303);assert.equal(res.headers.get("location"),"/login/forgot?sent=1");
  }
  assert.equal(delivered,0);assert.equal(jobs.length,1);
  await jobs[0]!();assert.equal(delivered,1);
});

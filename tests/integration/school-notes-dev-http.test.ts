import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const base = process.env.SCHOOL_NOTES_TEST_ORIGIN;
test("school note HTTP contract on an isolated seeded local directory", {
  skip: base ? false : "Requires a disposable local directory and two synthetic advisor accounts",
}, async () => {
  const url = new URL(base!);
  assert.ok(["localhost","127.0.0.1"].includes(url.hostname) && url.protocol === "http:");
  const credentials = process.env.SCHOOL_NOTES_TEST_PASSWORD!;
  async function login(email: string) {
    const response = await fetch(url.origin+"/api/v1/auth/login",{method:"POST",redirect:"manual",
      body:new URLSearchParams({email,password:credentials})});
    assert.equal(response.status,303);
    const cookie = response.headers.getSetCookie().map(v=>v.split(";")[0]).join("; ");
    assert.ok(cookie);
    return cookie;
  }
  const actor = await login(process.env.SCHOOL_NOTES_TEST_AUTHOR!);
  const other = await login(process.env.SCHOOL_NOTES_TEST_OTHER!);
  async function call(method:string, path:string, cookie:string, body?:object, key:string=randomUUID()) {
    const r = await fetch(path,{method,headers:{cookie,"content-type":"application/json","idempotency-key":key},
      body: body && JSON.stringify(body)});
    const payload = await r.json();
    return {status:r.status,data:payload.data,error:payload.error?.code};
  }
  const school = await call("POST",url.origin+"/api/v1/school-directory",actor,
    {action:"create", nameZh:"合成備註驗證", nameEn:"Synthetic HTTP notes"});
  assert.equal(school.status,200);
  const notes = url.origin+"/api/v1/school-directory/"+school.data.id+"/notes";
  const idKey = randomUUID();
  const create = () => call("POST",notes,actor,{body:"  Synthetic HTTP note  "},idKey);
  const first = await create();
  assert.equal(first.status,200);
  assert.equal(first.data.body,"Synthetic HTTP note");
  assert.deepEqual(await create(),first);
  for (const body of [" \n ","x".repeat(2001)]) {
    const invalid = await call("POST",notes,actor,{body});
    assert.deepEqual([invalid.status,invalid.error],[422,"VALIDATION_FAILED"]);
  }
  const path = notes+"/"+first.data.id;
  const updated = await call("PATCH",path,actor,{expected_record_version:1,body:"Updated"});
  assert.equal(updated.data.record_version,2);
  assert.ok(updated.data.edited_at);
  for (const [method,where,who,body,status,error] of [
    ["PATCH",path,actor,{expected_record_version:1,pinned:true},409,"STALE_VERSION"],
    ["PATCH",path,other,{expected_record_version:2,body:"Denied"},403,"FORBIDDEN"],
    ["DELETE",path,other,{expected_record_version:2},403,"FORBIDDEN"],
    ["DELETE",notes+"/"+randomUUID(),actor,{expected_record_version:1},404,"NOT_FOUND"],
  ] as const) {
    const result=await call(method,where,who,body);
    assert.deepEqual([result.status,result.error],[status,error]);
  }
  const ids=[first.data.id];
  for(let i=0;i<3;i++) ids.push((await call("POST",notes,actor,{body:"Synthetic pin "+i})).data.id);
  for(let i=0;i<2;i++) assert.equal((await call("PATCH",notes+"/"+ids[i],actor,{expected_record_version:i===0?2:1,pinned:true})).status,200);
  const raced=await Promise.all(ids.slice(2).map(id=>call("PATCH",notes+"/"+id,actor,{expected_record_version:1,pinned:true})));
  assert.deepEqual(raced.map(r=>r.status).sort(),[200,409]);
  assert.equal(raced.find(r=>r.status===409)?.error,"NOTE_PIN_LIMIT");
  const deleted=await call("DELETE",path,actor,{expected_record_version:3});
  assert.deepEqual(deleted.data,{id:first.data.id,deleted:true});
  assert.deepEqual((await create()).data,deleted.data);
  const list=await call("GET",notes,actor);
  assert.equal(list.status,200);
  assert.ok(list.data.can_create);
  assert.equal(list.data.pinned_limit,3);
  assert.ok(list.data.items.every((n:{id:string})=>n.id!==first.data.id));
});

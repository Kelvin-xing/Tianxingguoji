import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { OssSecurityCenterScanner } from "../../../modules/documents/infrastructure/oss-security-center.ts";
const objectKey="documents/10000000-0000-4000-8000-000000000001/versions/10000000-0000-4000-8000-000000000002";
const bytes="synthetic content";
const hashKey=createHash("sha256").update(bytes).digest("hex");
for(const scenario of ["clean","malicious","wrong bucket","wrong version","wrong digest","unavailable"]){
  test("Security Center exact-version verdict: "+scenario,async()=>{
    const scanner=new OssSecurityCenterScanner("synthetic",{
      async getBucketACL(){return {acl:"private"}},async getBucketVersioning(){return {versionStatus:"Enabled"}},
      async getBucketEncryption(){return {encryption:{SSEAlgorithm:"AES256"}}},
      async signatureUrlV4(method,ttl,opts,key){assert.equal(key,objectKey);assert.equal(opts.queries?.versionId,"v1");return "https://synthetic.invalid"}
    },{
      async createFileDetect(req){assert.equal(req.hashKey,hashKey);if(scenario==="unavailable")throw Error();return {body:{hashKey}}},
      async getFileDetectResult(){return {body:{resultList:[{hashKey:scenario==="wrong digest"?"other":hashKey,code:"200",result:scenario==="malicious"?1:0}]}}},
    },async()=>new Response(bytes,{headers:{"x-oss-version-id":scenario==="wrong version"?"v2":"v1"}}));
    assert.equal((await scanner.scan({bucket:scenario==="wrong bucket"?"another":"synthetic",objectKey,objectVersionId:"v1",requestId:"test"})).verdict,
      scenario==="clean"||scenario==="malicious"?scenario:"failed");
  })
}

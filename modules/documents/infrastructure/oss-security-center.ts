import "server-only";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as wait } from "node:timers/promises";
import { DOCUMENT_UPLOAD_MAX_BYTES } from "../domain/contract.ts";
import { signOssTransfer, type OssBucketClient } from "./oss-signed-transfer.ts";

type Result = { hashKey?: string; code?: string; result?: number };
interface DetectionClient {
  createFileDetect(request:{type:number;hashKey:string;downloadUrl:string}): Promise<{body?:{hashKey?:string}}>;
  getFileDetectResult(request:{type:number;hashKeyList:string[]}): Promise<{body?:{resultList?:Result[]}}>;
}
export function createDetectionClient(): DetectionClient {
  const require=createRequire(import.meta.url);
  const sdk=require("@alicloud/sas20181203");
  const { $OpenApiUtil }=createRequire(require.resolve("@alicloud/sas20181203"))("@alicloud/openapi-core");
  if (!process.env.SAS_ACCESS_KEY_ID || !process.env.SAS_ACCESS_KEY_SECRET) throw new Error("DOCUMENT_SCANNER_CONFIGURATION_INVALID");
  const client=new sdk.default(new $OpenApiUtil.Config({regionId:"cn-hongkong",accessKeyId:process.env.SAS_ACCESS_KEY_ID,
    accessKeySecret:process.env.SAS_ACCESS_KEY_SECRET,connectTimeout:3000,readTimeout:5000}));
  return {
    createFileDetect: input=>client.createFileDetect(new sdk.CreateFileDetectRequest(input)),
    getFileDetectResult: input=>client.getFileDetectResult(new sdk.GetFileDetectResultRequest(input)),
  };
}

export class OssSecurityCenterScanner {
  readonly scannerVersion="aliyun-security-center" as const;
  private readonly bucket:string;
  private readonly oss:OssBucketClient;
  private readonly detection:DetectionClient;
  private readonly request:typeof fetch;
  constructor(bucket:string,oss:OssBucketClient,detection:DetectionClient,request=fetch){
    this.bucket=bucket;
    this.oss=oss;
    this.detection=detection;
    this.request=request;
  }
  async scan(input:{bucket?:string;requestId:string;objectKey:string;objectVersionId:string}){
    const response=(verdict:"failed"|"malicious"|"clean")=>({...input,verdict,scannerVersion:this.scannerVersion});
    try {
      if(input.bucket!==this.bucket)return response("failed");
      const url=await signOssTransfer(this.oss,this.bucket,input.objectKey,{method:"GET",versionId:input.objectVersionId});
      const read=await this.request(url,{redirect:"error",signal:AbortSignal.timeout(10000)});
      if(!read.ok || read.headers.get("x-oss-version-id")!==input.objectVersionId || !read.body) return response("failed");
      const digest=createHash("sha256");
      let size=0;
      const reader=read.body.getReader();
      for(;;){
        const chunk=await reader.read();
        if(chunk.done)break;
        size+=chunk.value.byteLength;
        if(size>DOCUMENT_UPLOAD_MAX_BYTES){await reader.cancel();return response("failed");}
        digest.update(chunk.value);
      }
      if(size===0)return response("failed");
      // Security Center identifies content by digest. Bind it to a version by
      // reading that exact immutable version and supplying the same signed URL.
      const hashKey=digest.digest("hex");
      const created=await this.detection.createFileDetect({type:0,hashKey,downloadUrl:url});
      if(created.body?.hashKey!==hashKey)return response("failed");
      const deadline = Date.now() + 5 * 60_000;
      let interval = 1000;
      while (Date.now() < deadline) {
        const rows=(await this.detection.getFileDetectResult({type:0,hashKeyList:[hashKey]})).body?.resultList;
        const row=rows?.[0];
        if(Date.now() >= deadline || rows?.length!==1 || row?.hashKey!==hashKey || row.code!=="200")return response("failed");
        if(row.result===0)return response("clean");
        if(row.result===1)return response("malicious");
        if(row.result!==3)return response("failed");
        await wait(Math.min(interval, Math.max(0, deadline - Date.now())));
        interval = Math.min(interval * 2, 15000);
      }
    } catch { /* Provider output and private URLs must never reach the log. */ }
    return response("failed");
  }
}

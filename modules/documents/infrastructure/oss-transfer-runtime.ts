import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import type { DocumentCapabilitySigner, DocumentTransportAuthorization, DocumentTransferService } from "../application/transfer-service.ts";
import {getOssWorkerRuntime} from "./oss-worker-runtime.ts";
import { DOCUMENT_UPLOAD_INTENT_TTL_MS, DOCUMENT_DOWNLOAD_INTENT_TTL_MS, DOCUMENT_SCAN_POLICY_VERSION, DOCUMENT_UPLOAD_MAX_BYTES } from "../domain/contract.ts";
import { signOssTransfer, type OssBucketClient } from "./oss-signed-transfer.ts";


type Capability = {bucket:string;key:string;authorization:DocumentTransportAuthorization;exp:number} &
  ({op:"upload";type:string;checksum:string}|{op:"download";version:string});
export class OssTransferProxy implements DocumentCapabilitySigner {
  private readonly key:Buffer;
  private readonly origin:string;
  private readonly client:OssBucketClient;
  private readonly bucket:string;
  constructor(client:OssBucketClient,bucket:string,origin:string,secret:string){
    this.client=client;this.bucket=bucket;
    const url=new URL(origin);
    if(url.protocol!=="https:" || url.origin!==origin || secret.length<32)throw new Error("DOCUMENT_OSS_CONFIGURATION_INVALID");
    this.origin=origin;
    this.key=createHash("sha256").update("oss-transfer-v1\0").update(secret).digest();
  }
  private seal(capability:Capability){
    if(capability.bucket!==this.bucket)throw new Error("DOCUMENT_BUCKET_INVALID");
    const iv=randomBytes(12);
    const cipher=createCipheriv("aes-256-gcm",this.key,iv);
    const content=Buffer.concat([cipher.update(JSON.stringify(capability),"utf8"),cipher.final()]);
    return {url:this.origin+"/api/v1/documents/transfer/"+Buffer.concat([iv,cipher.getAuthTag(),content]).toString("base64url")};
  }
  async issueUploadIntent(i:Parameters<DocumentCapabilitySigner["issueUploadIntent"]>[0]){
    if(!i.authorization)throw new Error("DOCUMENT_AUTHORIZATION_REQUIRED");
    return this.seal({bucket:i.bucket,key:i.key,authorization:i.authorization,exp:Date.now()+DOCUMENT_UPLOAD_INTENT_TTL_MS,
      op:"upload",type:i.contentType,checksum:i.checksumSha256Base64});
  }
  async issueDownloadIntent(i:Parameters<DocumentCapabilitySigner["issueDownloadIntent"]>[0]){
    if(!i.authorization)throw new Error("DOCUMENT_AUTHORIZATION_REQUIRED");
    return this.seal({bucket:i.bucket,key:i.key,authorization:i.authorization,exp:Date.now()+DOCUMENT_DOWNLOAD_INTENT_TTL_MS,
      op:"download",version:i.providerVersionId});
  }
  async transfer(request:Request,token:string,service:DocumentTransferService,
    receive:(object:{bucket:string;key:string;version:string;size:number;type:string;checksum:string;organizationId:string})=>Promise<void>){
    if(!/^[A-Za-z0-9_-]{40,4096}$/.test(token))throw new Error("DOCUMENT_INTENT_INVALID");
    const raw=Buffer.from(token,"base64url");
    const cipher=createDecipheriv("aes-256-gcm",this.key,raw.subarray(0,12));
    cipher.setAuthTag(raw.subarray(12,28));
    const c=JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]).toString()) as Capability;
    if(c.exp<=Date.now()||c.bucket!==this.bucket||request.method!==(c.op==="upload"?"PUT":"GET"))throw new Error("DOCUMENT_INTENT_INVALID");
    const {requireDocumentActor}=await import("../server.ts");
    const actor=await requireDocumentActor();
    const options={actor,authorization:c.authorization,operation:c.op,bucket:c.bucket,key:c.key};
    if(c.op==="download"){
      return service.consumeCapability({...options,providerVersionId:c.version,execute:async()=>{
        const url=await signOssTransfer(this.client,c.bucket,c.key,{method:"GET",versionId:c.version});
        const source=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15000)});
        if(!source.ok||source.headers.get("x-oss-version-id")!==c.version)throw new Error("DOCUMENT_VERSION_INVALID");
        return new Response(await boundedBytes(source),{headers:{"cache-control":"no-store","content-disposition":"attachment","x-content-type-options":"nosniff","content-type":source.headers.get("content-type")??"application/octet-stream"}});
      }});
    }
    if(request.headers.get("content-type")!==c.type||request.headers.get("x-amz-checksum-sha256")!==c.checksum)throw new Error("DOCUMENT_INTENT_INVALID");
    const bytes=await boundedBytes(request);
    if(createHash("sha256").update(bytes).digest("base64")!==c.checksum)throw new Error("DOCUMENT_CHECKSUM_INVALID");
    const version=await service.consumeCapability({...options,execute:async()=>{
      const url=await signOssTransfer(this.client,c.bucket,c.key,{method:"PUT",contentType:c.type});
      const stored=await fetch(url,{method:"PUT",body:bytes,headers:{"Content-Type":c.type},redirect:"error",signal:AbortSignal.timeout(15000)});
      const version=stored.headers.get("x-oss-version-id");
      if(!stored.ok||!version||version==="null")throw new Error("DOCUMENT_UPLOAD_FAILED");
      return version;
    }});
    await receive({bucket:c.bucket,key:c.key,version,size:bytes.byteLength,type:c.type,checksum:c.checksum,organizationId:actor.organizationId});
    return new Response(null,{headers:{"cache-control":"no-store","x-amz-version-id":version}});
  }
}
async function boundedBytes(source:Request|Response){
  const reader=source.body?.getReader();
  if(!reader)throw new Error("DOCUMENT_EMPTY");
  let size=0;const chunks:Uint8Array[]=[];
  for(;;){
    const chunk=await reader.read();
    if(chunk.done)break;
    size+=chunk.value.byteLength;
    if(size>DOCUMENT_UPLOAD_MAX_BYTES){await reader.cancel();throw new Error("DOCUMENT_SIZE_INVALID");}
    chunks.push(chunk.value);
  }
  if(!size)throw new Error("DOCUMENT_EMPTY");
  return new Uint8Array(Buffer.concat(chunks,size));
}

export async function acceptOssTransfer(request:Request, token:string) {
  const {getDocumentTransferRuntime}=await import("./transfer-runtime.ts");
  const runtime=getDocumentTransferRuntime();
  if (!(runtime.objectStore instanceof OssTransferProxy)) return new Response(null,{status:404});
  try {
    return await runtime.objectStore.transfer(request,token,runtime.service,async object=>{
      const worker=getOssWorkerRuntime();
      if(worker.organizationId!==object.organizationId)throw new Error("DOCUMENT_ORGANIZATION_INVALID");
      const eventId=randomUUID();
      const event={eventId,requestId:"receipt-"+eventId,bucket:object.bucket,key:object.key,versionId:object.version,
        scanPolicyVersion:DOCUMENT_SCAN_POLICY_VERSION,deliveryAttempt:1};
      const receipt=await worker.receipts.receive(event,async signal=>{
        const url=await signOssTransfer(worker.oss,object.bucket,object.key,{method:"GET",versionId:object.version});
        const result=await fetch(url,{redirect:"error",signal});
        if(!result.ok || result.headers.get("x-oss-version-id")!==object.version)throw new Error("DOCUMENT_VERSION_INVALID");
        const bytes=await boundedBytes(result);
        return {sizeBytes:bytes.byteLength,contentType:result.headers.get("content-type")??"",
          checksumSha256Base64:createHash("sha256").update(bytes).digest("base64")};
      });
      if(receipt.status!=="ready" && receipt.status!=="duplicate")throw new Error("DOCUMENT_RECEIPT_UNAVAILABLE");
    });
  } catch {
    return new Response(null,{status:403,headers:{"cache-control":"no-store"}});
  }
}

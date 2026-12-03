import "server-only";

import { createRequire } from "node:module";
import { loadDocumentTransportConfig } from "../../../lib/runtime/document-transport-config.ts";
import { isOpaqueDocumentObjectKey } from "../domain/contract.ts";

export interface OssBucketClient {
  getBucketACL(bucket: string): Promise<{ acl: string }>;
  getBucketEncryption(bucket: string): Promise<{ encryption: { SSEAlgorithm: string } }>;
  getBucketVersioning(bucket: string): Promise<{ versionStatus: string }>;
  signatureUrlV4(method: string, seconds: number, request: {
    headers?: Record<string, string>;
    queries?: Record<string, string>;
  }, key: string): Promise<string>;
}

/** Only used after the caller has authorized the specific object version. */
export async function signOssTransfer(client: OssBucketClient, bucket: string, key: string,
  transfer: { method: "PUT"; contentType: string } | { method: "GET"; versionId: string }) {
  if (!isOpaqueDocumentObjectKey(key)) throw new Error("DOCUMENT_OBJECT_KEY_INVALID");
  const [acl, encryption, versioning] = await Promise.all([
    client.getBucketACL(bucket), client.getBucketEncryption(bucket), client.getBucketVersioning(bucket),
  ]);
  if (acl.acl !== "private" || !["AES256", "KMS"].includes(encryption.encryption.SSEAlgorithm) ||
      versioning.versionStatus !== "Enabled") throw new Error("DOCUMENT_BUCKET_POLICY_INVALID");
  if (transfer.method === "GET") {
    if (!transfer.versionId.trim()) throw new Error("DOCUMENT_VERSION_REQUIRED");
    return client.signatureUrlV4("GET", 300, { queries: { versionId: transfer.versionId } }, key);
  }
  return client.signatureUrlV4("PUT", 600, { headers: { "Content-Type": transfer.contentType } }, key);
}

export function createOssTransferClient(environment = process.env): OssBucketClient {
  const config = loadDocumentTransportConfig(environment);
  if (config.mode !== "production-oss") throw new Error("DOCUMENT_OSS_CONFIGURATION_INVALID");
  const Client = createRequire(import.meta.url)("ali-oss") as new (
    options: Record<string, string | boolean | undefined>
  ) => OssBucketClient;
  return new Client({
    region: "oss-cn-hongkong", bucket: config.bucket, secure: true, authorizationV4: true,
    accessKeyId: environment.OSS_ACCESS_KEY_ID, accessKeySecret: environment.OSS_ACCESS_KEY_SECRET,
  });
}

import "server-only";

import { createRequire } from "node:module";
import { loadDocumentTransportConfig } from "../../../lib/runtime/document-transport-config.ts";
import { DOCUMENT_UPLOAD_INTENT_TTL_MS, DOCUMENT_DOWNLOAD_INTENT_TTL_MS, isOpaqueDocumentObjectKey } from "../domain/contract.ts";

export interface OssBucketClient {
  getBucketACL(bucket: string): Promise<{ acl: string }>;
  getBucketEncryption(bucket: string): Promise<{ encryption: { SSEAlgorithm: string } }>;
  getBucketVersioning(bucket: string): Promise<{ versionStatus: string }>;
  signatureUrlV4(method: string, seconds: number, request: {
    headers?: Record<string, string>;
    queries?: Record<string, string>;
  }, key: string): Promise<string>;
}

export async function verifyBucket(client: OssBucketClient, bucket: string) {
  const [acl, encryption, versioning] = await Promise.all([
    client.getBucketACL(bucket), client.getBucketEncryption(bucket), client.getBucketVersioning(bucket),
  ]);
  if (acl.acl !== "private" || !["AES256", "KMS"].includes(encryption.encryption.SSEAlgorithm) ||
      versioning.versionStatus !== "Enabled") throw new Error("DOCUMENT_BUCKET_POLICY_INVALID");
}

/** Only used after the caller has authorized the specific object version. */
export async function signOssTransfer(client: OssBucketClient, bucket: string, key: string,
  transfer: { method: "PUT"; contentType: string } | { method: "GET"; versionId: string }) {
  if (!isOpaqueDocumentObjectKey(key)) throw new Error("DOCUMENT_OBJECT_KEY_INVALID");
  if (transfer.method === "GET") {
    if (!transfer.versionId.trim()) throw new Error("DOCUMENT_VERSION_REQUIRED");
    return client.signatureUrlV4("GET", DOCUMENT_DOWNLOAD_INTENT_TTL_MS / 1000, { queries: { versionId: transfer.versionId } }, key);
  }
  return client.signatureUrlV4("PUT", DOCUMENT_UPLOAD_INTENT_TTL_MS / 1000, { headers: { "Content-Type": transfer.contentType } }, key);
}

let cached: OssBucketClient | undefined;
let policyAvailable: (() => boolean) | undefined;

export function monitorBucketPolicy(client: OssBucketClient, bucket: string) {
  let current: Promise<void>;
  let available = false;
  let markReady!: () => void;
  const ready = new Promise<void>((resolve) => { markReady = resolve; });

  function schedule(delay: number) {
    setTimeout(check, delay).unref();
  }

  function check() {
    current = verifyBucket(client, bucket);
    void current.then(() => {
      available = true;
      markReady();
      schedule(3_600_000);
    }, () => {
      available = false;
      schedule(60_000);
    });
  }

  check();
  const guardedClient: OssBucketClient = Object.create(client);
  guardedClient.signatureUrlV4 = async (...args) => {
    await current;
    return client.signatureUrlV4(...args);
  };
  return { ready, guardedClient, isAvailable: () => available };
}

export function initializeOssBucketPolicy() {
  createOssTransferClient();
}

export function isOssBucketAvailable() {
  return policyAvailable?.() === true;
}

export function createOssTransferClient(environment = process.env): OssBucketClient {
  const config = loadDocumentTransportConfig(environment);
  if (config.mode !== "production-oss") throw new Error("DOCUMENT_OSS_CONFIGURATION_INVALID");
  const Client = createRequire(import.meta.url)("ali-oss") as new (
    options: Record<string, string | boolean | undefined>
  ) => OssBucketClient;
  if (cached) return cached;
  const client = new Client({
    region: "oss-cn-hongkong", bucket: config.bucket, secure: true, authorizationV4: true,
    accessKeyId: environment.OSS_ACCESS_KEY_ID, accessKeySecret: environment.OSS_ACCESS_KEY_SECRET,
  });
  const monitor = monitorBucketPolicy(client, config.bucket);
  policyAvailable = monitor.isAvailable;
  cached = monitor.guardedClient;
  return cached;
}

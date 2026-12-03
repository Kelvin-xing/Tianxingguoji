import assert from "node:assert/strict";
import test from "node:test";
import { verifyBucket, signOssTransfer, type OssBucketClient } from "../../../modules/documents/infrastructure/oss-signed-transfer.ts";
const key = "documents/10000000-0000-4000-8000-000000000001/versions/10000000-0000-4000-8000-000000000002";
const privateBucket: OssBucketClient = {
  async getBucketACL() { return { acl: "private" }; },
  async getBucketEncryption() { return { encryption: { SSEAlgorithm: "AES256" } }; },
  async getBucketVersioning() { return { versionStatus: "Enabled" }; },
  async signatureUrlV4(method, seconds, request, object) {
    assert.equal(object, key);
    assert.equal(seconds, method === "GET" ? 300 : 600);
    if (method === "GET") assert.equal(request.queries?.versionId, "synthetic");
    else assert.equal(request.headers?.["Content-Type"], "application/pdf");
    return "https://synthetic.invalid";
  },
};
test("OSS signs only a private, encrypted, versioned bucket and an opaque key", async () => {
  const put = { method: "PUT", contentType: "application/pdf" } as const;
  await verifyBucket(privateBucket,"synthetic");
  await signOssTransfer(privateBucket, "synthetic", key, put);
  await signOssTransfer(privateBucket, "synthetic", key, { method: "GET", versionId: "synthetic" });
  for (const override of [
    { getBucketACL: async () => ({ acl: "public-read" }) },
    { getBucketEncryption: async () => ({ encryption: { SSEAlgorithm: "" } }) },
    { getBucketVersioning: async () => ({ versionStatus: "Suspended" }) },
  ]) await assert.rejects(verifyBucket({ ...privateBucket, ...override }, "synthetic"));
  await assert.rejects(signOssTransfer(privateBucket, "synthetic", "student.pdf", put));
});

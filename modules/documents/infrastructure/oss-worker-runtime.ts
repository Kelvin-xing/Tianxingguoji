import "server-only";
import { getApplicationTenantRunner } from "../../shared/server.ts";
import { loadDocumentTransportConfig } from "../../../lib/runtime/document-transport-config.ts";
import { DocumentObjectReceiptService } from "../application/object-receipt-service.ts";
import { DocumentScanService } from "../application/scan-service.ts";
import { PostgresqlDocumentScanRepository } from "./postgresql-scan-repository.ts";
import { createOssTransferClient } from "./oss-signed-transfer.ts";
import { createDetectionClient, OssSecurityCenterScanner } from "./oss-security-center.ts";

export function getOssWorkerRuntime() {
  const config = loadDocumentTransportConfig();
  if (config.mode !== "production-oss") throw new Error("DOCUMENT_WORKER_UNAVAILABLE");
  const organizationId = process.env.DOCUMENT_ORGANIZATION_ID ?? "";
  const workerContextId = process.env.DOCUMENT_WORKER_CONTEXT_ID ?? "";
  const repository = new PostgresqlDocumentScanRepository(getApplicationTenantRunner(), { organizationId, workerContextId, oss: true });
  const service = new DocumentScanService({ repository });
  const oss = createOssTransferClient();
  return { organizationId, oss, service,
    receipts: new DocumentObjectReceiptService({ repository, organizationId }),
    scanner: new OssSecurityCenterScanner(config.bucket, oss, createDetectionClient()),
    claimNextScan: () => repository.claimNextScan(event => service.prepareClaim(event)),
  };
}

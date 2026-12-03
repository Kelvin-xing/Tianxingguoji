import "server-only";

import { Pool } from "pg";

import { loadRuntimeEnvironment } from "../../../lib/runtime/runtime-environment.ts";
import {
  loadTestDatabaseConfiguration,
} from "../../../lib/runtime/test-database-config.ts";
import { createTenantTransactionRunner, type DatabasePool } from "./db.ts";
import { getLocalApplicationTenantRunner } from "./local-postgresql.ts";

const globalForApplicationPostgresql = globalThis as typeof globalThis & {
  __txTestApplicationPool?: Pool;
};

export class ApplicationTenantRuntimeUnavailable extends Error {
  constructor() {
    super("Application tenant runtime is not configured.");
    this.name = "ApplicationTenantRuntimeUnavailable";
  }
}

export function getApplicationTenantRunner() {
  const runtime = loadRuntimeEnvironment();
  if (runtime.appRuntimeMode === "local-synthetic") {
    return getLocalApplicationTenantRunner();
  }
  if (runtime.appRuntimeMode === "production-aws" && runtime.authMode === "internal-email") {
    const url=new URL(process.env.DATABASE_URL ?? "");
    if (url.protocol !== "postgresql:" || url.username !== "tianxing_app" || !url.password ||
        !["localhost","127.0.0.1","[::1]","postgres"].includes(url.hostname) || url.search || url.hash)
      throw new ApplicationTenantRuntimeUnavailable();
    globalForApplicationPostgresql.__txTestApplicationPool ??= new Pool({connectionString:url.href,max:8,
      connectionTimeoutMillis:5000,statement_timeout:30000});
    return createTenantTransactionRunner(globalForApplicationPostgresql.__txTestApplicationPool as unknown as DatabasePool,
      {expectedLoginUser:"tianxing_app"});
  }
  if (runtime.appRuntimeMode !== "test-database") {
    throw new ApplicationTenantRuntimeUnavailable();
  }

  const config = loadTestDatabaseConfiguration();
  if (!globalForApplicationPostgresql.__txTestApplicationPool) {
    globalForApplicationPostgresql.__txTestApplicationPool = new Pool({
      connectionString: config.database.connectionString,
      application_name: "tianxing-test-application",
      max: config.poolMax,
      connectionTimeoutMillis: config.connectionTimeoutMs,
      statement_timeout: config.statementTimeoutMs,
      ssl: config.ssl,
    });
  }
  return createTenantTransactionRunner(
    globalForApplicationPostgresql.__txTestApplicationPool as unknown as DatabasePool,
    {
      expectedLoginUser: config.database.loginUser,
    },
  );
}

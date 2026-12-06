import assert from "node:assert/strict";
import test from "node:test";
import { getCandidateGuardianContextRuntime } from "../../modules/cases/infrastructure/candidate-guardian-context-runtime.ts";
import { getCaseReferralSourceRuntime, getCaseWorkspaceRuntime } from "../../modules/cases/infrastructure/runtime.ts";
import { getSchoolTargetRuntime } from "../../modules/cases/infrastructure/school-target-runtime.ts";
import { getCaseTransitionRuntime } from "../../modules/cases/infrastructure/transition-runtime.ts";
import { getGuardianConfirmationOptionsRuntime } from "../../modules/crm/infrastructure/guardian-confirmation-options-runtime.ts";
import { getDuplicateReviewRuntime } from "../../modules/crm/infrastructure/legacy-duplicate-runtime.ts";
import { getPotentialDuplicateRuntime, getReferralSourceRuntime, getDeletionReviewRuntime, getGuardianRelationshipRuntime, getStudentReadRuntime, getProfileMaintenanceRuntime, getStudentCreateRuntime } from "../../modules/crm/infrastructure/runtime.ts";
import { getDocumentVersionRuntime } from "../../modules/documents/infrastructure/version-runtime.ts";
import { getDocumentWorkspaceRuntime } from "../../modules/documents/infrastructure/workspace-runtime.ts";
import { getPortalRuntime } from "../../modules/external-portal/infrastructure/runtime.ts";
import { getUserDirectoryRuntime } from "../../modules/identity/infrastructure/user-directory-runtime.ts";
import { getCaseDashboardRuntime } from "../../modules/operations/infrastructure/case-dashboard-runtime.ts";
import { getSchoolOptionsRuntime } from "../../modules/schools/infrastructure/school-options-runtime.ts";
import { getTaskWorkflowRuntime } from "../../modules/tasks/infrastructure/runtime.ts";

const factories = [
  getCandidateGuardianContextRuntime,
  getCaseReferralSourceRuntime,
  getCaseWorkspaceRuntime,
  getSchoolTargetRuntime,
  getCaseTransitionRuntime,
  getGuardianConfirmationOptionsRuntime,
  getDuplicateReviewRuntime,
  getPotentialDuplicateRuntime,
  getReferralSourceRuntime,
  getDeletionReviewRuntime,
  getGuardianRelationshipRuntime,
  getStudentReadRuntime,
  getProfileMaintenanceRuntime,
  getStudentCreateRuntime,
  getDocumentVersionRuntime,
  getDocumentWorkspaceRuntime,
  getPortalRuntime,
  getUserDirectoryRuntime,
  getCaseDashboardRuntime,
  getSchoolOptionsRuntime,
  getTaskWorkflowRuntime,
];

test("production database runtimes require internal email, including after initialization", async t => {
  const keys = ["APP_ENV", "NODE_ENV", "APP_RUNTIME_MODE", "AUTH_MODE", "DATABASE_URL", "PORTAL_SECRET_PEPPER", "VERCEL", "VERCEL_ENV"];
  const previous = new Map(keys.map(key => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  Object.assign(process.env, {
    APP_ENV: "production", NODE_ENV: "production", APP_RUNTIME_MODE: "production-aws",
    DATABASE_URL: "postgresql://tianxing_app:synthetic@localhost:5432/tianxing",
    PORTAL_SECRET_PEPPER: "synthetic-production-runtime-test-only",
  });
  for (const factory of factories) {
    await t.test(factory.name, () => {
      process.env.AUTH_MODE = "internal-email";
      assert.ok(factory());
      for (const mode of ["database-test", "cognito", "local-synthetic"]) {
        process.env.AUTH_MODE = mode;
        assert.throws(() => factory());
      }
    });
  }
});

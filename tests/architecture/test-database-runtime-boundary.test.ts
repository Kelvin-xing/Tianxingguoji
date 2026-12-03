import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";

// Explicit reviewed compositions, not a generated snapshot of runtime discovery.
const APPROVED_RUNTIMES = Object.freeze([
  "modules/access/infrastructure/member-management-runtime.ts", // BR-014: invitations and account maintenance
  "modules/access/infrastructure/trial-member-runtime.ts", // BR-015: trial-level administration
  "modules/cases/infrastructure/candidate-guardian-context-runtime.ts", // BR-033: confirmation by linked guardian
  "modules/cases/infrastructure/interview-invitation-runtime.ts", // BR-034/BR-036: interview facts
  "modules/cases/infrastructure/runtime.ts", // case workspace
  "modules/cases/infrastructure/school-result-runtime.ts", // accepted e9ab41b: official application outcomes
  "modules/cases/infrastructure/school-target-runtime.ts", // immutable application targets
  "modules/cases/infrastructure/transition-runtime.ts", // authoritative case transitions
  "modules/crm/infrastructure/guardian-confirmation-options-runtime.ts", // BR-022: existing guardian relationships
  "modules/crm/infrastructure/legacy-duplicate-runtime.ts", // historical isolation only; six commands must deny all roles
  "modules/crm/infrastructure/runtime.ts", // student reads and authorized intake
  "modules/documents/infrastructure/oss-worker-runtime.ts", // tenant-scoped delivery
  "modules/documents/infrastructure/scan-runtime.ts", // file scan lifecycle
  "modules/documents/infrastructure/transfer-runtime.ts", // authorized upload/download
  "modules/documents/infrastructure/version-runtime.ts", // immutable document versions
  "modules/documents/infrastructure/workspace-runtime.ts", // scoped metadata reads
  "modules/email/infrastructure/password-mail.ts", // tenant-scoped delivery
  "modules/email/infrastructure/runtime.ts", // internal email delivery
  "modules/email/infrastructure/settings-runtime.ts", // Founder-only email settings
  "modules/email/infrastructure/template-runtime.ts", // existing email templates
  "modules/external-portal/infrastructure/runtime.ts", // BR-060: restricted read-only portal
  "modules/identity/infrastructure/user-directory-runtime.ts", // employee directory/profile
  "modules/notifications/infrastructure/runtime.ts", // internal notification reads
  "modules/operations/infrastructure/case-dashboard-runtime.ts", // approved today-trial-levels projection
  "modules/schools/infrastructure/school-options-runtime.ts", // b7c16be: new directory options
  "modules/tasks/infrastructure/p3-read-runtime.ts", // scoped task read projection
  "modules/tasks/infrastructure/runtime.ts", // assigned task commands
]);

const APPROVED_ROUTES = Object.freeze([
  "app/api/v1/cases/[caseId]/assessment/background-completion/route.ts",
  "app/api/v1/cases/[caseId]/assessment/route.ts",
  "app/api/v1/cases/[caseId]/candidate-lists/[versionId]/guardian-decision/route.ts", // BR-033: guardian decision
  "app/api/v1/cases/[caseId]/candidate-lists/[versionId]/review/route.ts", // BR-033: internal review
  "app/api/v1/cases/[caseId]/candidate-lists/route.ts", // BR-033: candidate versions
  "app/api/v1/cases/[caseId]/lifecycle/route.ts", // BR-039: manual case closure
  "app/api/v1/cases/[caseId]/route.ts",
  "app/api/v1/cases/[caseId]/school-targets/route.ts",
  "app/api/v1/cases/[caseId]/workflow-actions/route.ts", // e9ab41b: explicit authoritative workflow actions
  "app/api/v1/cases/intake-options/route.ts", // scoped case-intake options
  "app/api/v1/cases/route.ts",
  "app/api/v1/students/[studentId]/route.ts",
  "app/api/v1/students/route.ts",
]);
// The former transitions route is retired (404), not authorized by this list.

test("enables test-database composition only for explicitly reviewed runtimes", async () => {
  const actual = await filesUnder("modules").then(async (files) => {
    const matches = await Promise.all(files.map(async (file) =>
      (await readFile(file, "utf8")).includes("getApplicationTenantRunner") ? file : null));
    return matches.filter((file): file is string => file !== null &&
      file !== "modules/shared/infrastructure/application-postgresql.ts").sort();
  });
  assert.deepEqual(actual, APPROVED_RUNTIMES);
});

test("freezes the reviewed API v1 routes composed by those runtimes", async () => {
  const runtimePattern = /get(?:StudentRead|CaseWorkspace|CaseTransition|SchoolTarget)Runtime/;
  const actual = await filesUnder("app/api/v1").then(async (files) => {
    const matches = await Promise.all(files.map(async (file) =>
      runtimePattern.test(await readFile(file, "utf8")) ? file : null));
    return matches.filter((file): file is string => file !== null).sort();
  });
  assert.deepEqual(actual, APPROVED_ROUTES);
});

async function filesUnder(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  }));
  return files.flat().filter((file) => /\.(?:ts|tsx)$/.test(file));
}

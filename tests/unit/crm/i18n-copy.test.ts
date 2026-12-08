import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../../", import.meta.url);
const files = [
  "app/(erp)/students/page.tsx",
  "app/(erp)/students/new/page.tsx",
  "components/crm/StudentCreateForm.tsx",
  "components/crm/CaseIntakeWorkspace.tsx",
  "components/crm/StudentDetailView.tsx",
  "components/crm/ProfileEditPanel.tsx",
  "components/crm/PendingDeletionRequestControl.tsx",
  "components/crm/GuardianRelationshipPanel.tsx",
  "components/crm/NewGuardianRelationshipForm.tsx",
  "components/crm/ReferralSourceDetail.tsx",
  "components/crm/ReferralSourcesDirectory.tsx",
  "components/crm/DeletionRequestsQueue.tsx",
  "components/crm/DeletionDecisionControl.tsx",
  "app/(erp)/cases/page.tsx",
  "components/cases/CaseStageControls.tsx",
  "components/cases/CaseStageTimeline.tsx",
  "components/cases/CaseHeader.tsx",
  "components/cases/F3CaseSection.tsx",
  "components/cases/CaseReferralSourcePanel.tsx",
  "components/cases/InterviewInvitationsPanel.tsx",
  "components/cases/AssessmentEditor.tsx",
  "app/(erp)/today/page.tsx",
  "app/(erp)/admin/access/page.tsx",
  "components/access/TrialMemberPanel.tsx",
  "components/layout/TopBar.tsx",
  "app/(erp)/admin/email/page.tsx",
  "app/(erp)/admin/email/templates/page.tsx",
  "app/(erp)/profile/page.tsx",
  "components/notifications/NotificationsWorkspace.tsx",
  "app/(erp)/notifications/page.tsx",
  "components/audit/AuditWorkspace.tsx",
  "components/schools/SchoolNotesCard.tsx",
  "components/states/WorkspaceState.tsx",
  "app/(auth)/login/page.tsx",
  "app/(auth)/login/InternalEmailLoginForm.tsx",
  "app/(auth)/login/DatabaseTestLoginForm.tsx",
  "app/(auth)/login/activate/page.tsx",
  "app/(auth)/login/activate/InviteActivationForm.tsx",
  "app/(portal)/portal/workspace/page.tsx",
  "app/(portal)/portal/access/page.tsx",
];
// Business data that must stay Chinese whatever the UI language: the default sender name
// saved into email settings. The email preview's fixed lines now come from zh-TW.json.
const allowedChinese = ["天星顧問"];

test("student and case intake screens take every label from both language files", async () => {
  const [zh, en] = await Promise.all(["zh-TW", "en"].map(async (language) =>
    JSON.parse(await readFile(new URL(`i18n/${language}.json`, root), "utf8")) as Record<string, unknown>));
  const keys = (value: unknown, prefix = ""): string[] => typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([key, child]) => keys(child, `${prefix}${key}.`)) : [prefix.slice(0, -1)];
  for (const namespace of ["studentUi", "caseIntakeUi", "referralUi", "deletionUi", "caseUi", "assessmentUi", "todayUi", "accessUi", "emailUi", "profileUi", "notificationUi", "auditUi", "loginUi", "portalUi", "schoolNotes", "crawlerUi", "schoolAdmissions"]) assert.deepEqual(keys(en[namespace]).sort(), keys(zh[namespace]).sort(), namespace);
  const lookup = (language: Record<string, unknown>, key: string) =>
    key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], language);
  for (const path of files) {
    const source = await readFile(new URL(path, root), "utf8");
    assert.doesNotMatch(allowedChinese.reduce((text, allowed) => text.split(allowed).join(""), source), /[一-鿿]/u, `${path} still has hard-coded Chinese`);
    for (const [, key] of source.matchAll(/\bt\(\s*["'`]([\w.]+)["'`]/g)) {
      assert.equal(typeof lookup(zh, key!), "string", `zh-TW missing ${key} (${path})`);
      assert.equal(typeof lookup(en, key!), "string", `en missing ${key} (${path})`);
    }
  }
});

test("dates on translated screens follow the chosen language", async () => {
  const { readdir } = await import("node:fs/promises");
  const offenders: string[] = [];
  for (const dir of ["app", "components"]) {
    for (const entry of await readdir(new URL(dir, root), { recursive: true })) {
      if (!/\.tsx?$/.test(entry)) continue;
      const path = `${dir}/${entry}`;
      const source = await readFile(new URL(path, root), "utf8");
      if (/toLocale(?:Date|Time)?String\(\s*['"]zh-HK['"]/.test(source) || /DateTimeFormat\(\s*['"]zh-HK['"]/.test(source)) offenders.push(path);
    }
  }
  assert.deepEqual(offenders, []);
});

test("notices kept in state hold a Copy, never already translated text", async () => {
  const { readdir } = await import("node:fs/promises");
  const offenders: string[] = [];
  for (const dir of ["app", "components"]) {
    for (const entry of await readdir(new URL(dir, root), { recursive: true })) {
      if (!/\.tsx?$/.test(entry)) continue;
      const path = `${dir}/${entry}`;
      const source = await readFile(new URL(path, root), "utf8");
      if (/\b(?:set[A-Z]\w*|saved)\(\s*(?:i18n\.)?t\(/.test(source)) offenders.push(path);
    }
  }
  assert.deepEqual(offenders, []);
});

import {
  isWorkspaceCapability as isAccessWorkspaceCapability,
  type OrganizationRole,
  type WorkspaceCapability,
} from "../../modules/access/public.ts";

export interface WorkspaceAuthDto {
  readonly user_id: string;
  readonly organization_id: string;
  readonly nickname: string | null;
  readonly role: OrganizationRole;
  readonly capabilities: readonly WorkspaceCapability[];
}

export interface WorkspaceNavigationItem {
  readonly href: string;
  readonly labelKey: string;
  readonly icon: "activity" | "book-open" | "briefcase" | "clipboard" | "file-text" | "layout-dashboard" | "mail" | "shield" | "sparkles" | "users";
  readonly capability: WorkspaceCapability;
  readonly exact?: boolean;
}

export const WORKSPACE_NAVIGATION = Object.freeze([
  { href: "/today", labelKey: "nav.today", icon: "layout-dashboard", capability: "today.read", exact: true },
  { href: "/cases", labelKey: "nav.cases", icon: "briefcase", capability: "cases.read" },
  { href: "/students", labelKey: "nav.studentsAndGuardians", icon: "users", capability: "students.read" },
  { href: "/school-directory", labelKey: "nav.schoolData", icon: "book-open", capability: "school_directory.manage" },
  { href: "/tasks", labelKey: "nav.tasks", icon: "clipboard", capability: "tasks.read" },
  { href: "/documents", labelKey: "nav.documents", icon: "file-text", capability: "documents.read" },
  { href: "/audit", labelKey: "nav.audit", icon: "activity", capability: "audit.read" },
] as const satisfies readonly WorkspaceNavigationItem[]);

export const ADMIN_NAVIGATION = Object.freeze([
  { href: "/admin/access", labelKey: "nav.access", icon: "shield", capability: "access.manage" },
  { href: "/admin/email", labelKey: "nav.emailSettings", icon: "mail", capability: "email.settings.manage", exact: true },
  { href: "/admin/email/templates", labelKey: "nav.emailTemplates", icon: "file-text", capability: "email.templates.manage", exact: true },
  { href: "/admin/crawler-ai", labelKey: "nav.crawlerSettings", icon: "sparkles", capability: "school_crawler.settings.manage", exact: true },
] as const satisfies readonly WorkspaceNavigationItem[]);

const ALL_NAVIGATION: readonly WorkspaceNavigationItem[] = [...WORKSPACE_NAVIGATION, ...ADMIN_NAVIGATION];

export function hasWorkspaceCapability(capabilities: readonly WorkspaceCapability[], capability: WorkspaceCapability): boolean {
  return capabilities.includes(capability);
}

export function visibleWorkspaceNavigation(capabilities: readonly WorkspaceCapability[]): readonly WorkspaceNavigationItem[] {
  return ALL_NAVIGATION.filter((item) => hasWorkspaceCapability(capabilities, item.capability));
}

export function capabilityForPath(pathname: string): WorkspaceCapability | null {
  if (pathname === "/school-directory" || pathname.startsWith("/school-directory/")) return "school_directory.manage";
  const item = ALL_NAVIGATION.find((candidate) => candidate.exact ? pathname === candidate.href : pathname === candidate.href || pathname.startsWith(`${candidate.href}/`));
  return item?.capability ?? null;
}

// Pages outside the top navigation that still deserve their own tab title.
const EXTRA_PAGE_TITLES: readonly (readonly [string, string])[] = [
  ["/referral-sources", "referralUi.title"],
  ["/notifications", "layout.notifications"],
  ["/profile", "layout.profile"],
  ["/login/forgot", "loginUi.forgot.title"],
  ["/login/reset", "loginUi.reset.title"],
  ["/login", "loginUi.title"],
  ["/portal", "portalUi.progress"],
];

/** Translation key naming the section a path belongs to, for the browser tab title. */
export function pageTitleKeyForPath(pathname: string): string | null {
  const item = ALL_NAVIGATION.find((candidate) => candidate.exact ? pathname === candidate.href : pathname === candidate.href || pathname.startsWith(`${candidate.href}/`));
  if (item) return item.labelKey;
  const extra = EXTRA_PAGE_TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return extra ? extra[1] : null;
}

export function defaultWorkspacePath(capabilities: readonly WorkspaceCapability[]): "/today" | "/tasks" {
  return hasWorkspaceCapability(capabilities, "today.read") ? "/today" : "/tasks";
}

export function isContractorWorkspace(capabilities: readonly WorkspaceCapability[]): boolean {
  return hasWorkspaceCapability(capabilities, "tasks.read") && !hasWorkspaceCapability(capabilities, "today.read") && !hasWorkspaceCapability(capabilities, "cases.read") && !hasWorkspaceCapability(capabilities, "students.read") && !hasWorkspaceCapability(capabilities, "documents.read");
}

export function isOrganizationRole(value: unknown): value is OrganizationRole {
  return value === "founder" || value === "admin" || value === "advisor" || value === "data_reviewer" || value === "contractor" || value === "l1" || value === "l2" || value === "l3";
}

/** Data Reviewer and crawler surfaces are retained only for historical compatibility, not Release 1 entry. */
export function isReleaseOneInternalRole(role: OrganizationRole): role is Exclude<OrganizationRole, "data_reviewer"> {
  return role !== "data_reviewer";
}

export function isWorkspaceCapability(value: unknown): value is WorkspaceCapability {
  return isAccessWorkspaceCapability(value);
}

export function decodeWorkspaceAuth(value: unknown): WorkspaceAuthDto {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new TypeError("Invalid workspace identity response.");
  const record = value as Record<string, unknown>;
  if (typeof record.user_id !== "string" || typeof record.organization_id !== "string" || (record.nickname !== null && typeof record.nickname !== "string") || !isOrganizationRole(record.role) || !Array.isArray(record.capabilities) || !record.capabilities.every(isWorkspaceCapability)) throw new TypeError("Invalid workspace identity response.");
  return { user_id: record.user_id, organization_id: record.organization_id, nickname: record.nickname, role: record.role, capabilities: Object.freeze([...record.capabilities]) };
}

export function nicknameInitial(nickname: string | null): string {
  const normalized = nickname?.trim();
  return normalized ? (Array.from(normalized)[0] ?? "?") : "?";
}

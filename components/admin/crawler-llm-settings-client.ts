import { requestApi } from "../../lib/api/client.ts";

/** School crawler LLM settings (BR-051 v74, Schools contract 9.2). */
export const CRAWLER_LLM_SETTINGS_PATH = "/api/v1/school-crawler/llm-settings";

export const CRAWLER_LLM_PROVIDERS = ["openai", "anthropic"] as const;
export type CrawlerLlmProvider = (typeof CRAWLER_LLM_PROVIDERS)[number];
export const CRAWLER_REASONING_EFFORTS = ["none", "low", "medium", "high", "xhigh", "max"] as const;
export type CrawlerReasoningEffort = (typeof CRAWLER_REASONING_EFFORTS)[number];
export const CRAWLER_TEST_CODES = ["OK", "AUTH_FAILED", "UNREACHABLE", "MODEL_NOT_FOUND", "TIMEOUT", "UNEXPECTED_RESPONSE"] as const;
export type CrawlerTestCode = (typeof CRAWLER_TEST_CODES)[number];

export const LIMITS = Object.freeze({
  baseUrlMax: 200,
  timeout: [10, 600] as const,
  maxOutputTokens: [256, 64000] as const,
  perRun: [0, 100] as const,
  repairDays: [0, 90] as const,
  apiKey: [8, 512] as const,
});

export interface CrawlerUsagePolicy {
  readonly bootstrapEnabled: boolean;
  readonly repairEnabled: boolean;
  readonly scheduledCrawlEnabled: boolean;
  readonly maxBootstrapsPerRun: number;
  readonly maxRepairsPerRun: number;
  readonly minDaysBetweenRepairs: number;
}

export interface CrawlerLlmSettings {
  readonly configured: boolean;
  readonly enabled: boolean;
  readonly provider: CrawlerLlmProvider | null;
  readonly baseUrl: string | null;
  readonly apiKeyLast4: string | null;
  readonly model: string | null;
  readonly reviewModel: string | null;
  readonly reasoningEffort: CrawlerReasoningEffort | null;
  readonly timeoutSeconds: number | null;
  readonly maxOutputTokens: number | null;
  readonly usagePolicy: CrawlerUsagePolicy | null;
  readonly recordVersion: number | null;
  readonly updatedAt: string | null;
  readonly updatedByDisplayName: string | null;
}

/** Form values are strings so half-typed numbers survive until validation. */
export interface CrawlerLlmForm {
  enabled: boolean;
  provider: CrawlerLlmProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
  reviewModel: string;
  reasoningEffort: CrawlerReasoningEffort | "";
  timeoutSeconds: string;
  maxOutputTokens: string;
  bootstrapEnabled: boolean;
  repairEnabled: boolean;
  scheduledCrawlEnabled: boolean;
  maxBootstrapsPerRun: string;
  maxRepairsPerRun: string;
  minDaysBetweenRepairs: string;
}

export type CrawlerFormField =
  | "baseUrl" | "apiKey" | "model" | "reviewModel" | "timeoutSeconds" | "maxOutputTokens"
  | "maxBootstrapsPerRun" | "maxRepairsPerRun" | "minDaysBetweenRepairs";

// A type alias (not an interface) so it satisfies the API client's JSON body type.
export type CrawlerLlmBody = {
  readonly enabled: boolean;
  readonly provider: CrawlerLlmProvider;
  readonly base_url: string;
  readonly api_key: string | null;
  readonly model: string;
  readonly review_model: string;
  readonly reasoning_effort: CrawlerReasoningEffort | null;
  readonly timeout_seconds: number;
  readonly max_output_tokens: number;
  readonly usage_policy: {
    readonly bootstrap_enabled: boolean;
    readonly repair_enabled: boolean;
    readonly scheduled_crawl_enabled: boolean;
    readonly max_bootstraps_per_run: number;
    readonly max_repairs_per_run: number;
    readonly min_days_between_repairs: number;
  };
};

const MODEL_ID = /^[A-Za-z0-9._:/-]{1,100}$/;
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

export function formFromSettings(settings: CrawlerLlmSettings): CrawlerLlmForm {
  const policy = settings.usagePolicy;
  return {
    enabled: settings.configured ? settings.enabled : true,
    provider: settings.provider ?? "openai",
    baseUrl: settings.baseUrl ?? "",
    apiKey: "",
    model: settings.model ?? "",
    reviewModel: settings.reviewModel ?? "",
    reasoningEffort: settings.reasoningEffort ?? "",
    timeoutSeconds: String(settings.timeoutSeconds ?? 90),
    maxOutputTokens: String(settings.maxOutputTokens ?? 3000),
    bootstrapEnabled: policy?.bootstrapEnabled ?? true,
    repairEnabled: policy?.repairEnabled ?? true,
    scheduledCrawlEnabled: policy?.scheduledCrawlEnabled ?? false,
    maxBootstrapsPerRun: String(policy?.maxBootstrapsPerRun ?? 10),
    maxRepairsPerRun: String(policy?.maxRepairsPerRun ?? 15),
    minDaysBetweenRepairs: String(policy?.minDaysBetweenRepairs ?? 7),
  };
}

/** Returns the request body, or the fields that are wrong. `configured` decides whether a key is required. */
export function validateCrawlerForm(form: CrawlerLlmForm, configured: boolean):
  { readonly body: CrawlerLlmBody; readonly invalid: readonly [] } | { readonly body: null; readonly invalid: readonly CrawlerFormField[] } {
  const invalid: CrawlerFormField[] = [];
  const baseUrl = form.baseUrl.trim();
  if (!validBaseUrl(baseUrl)) invalid.push("baseUrl");
  const apiKey = form.apiKey.trim();
  if (apiKey ? !(apiKey.length >= LIMITS.apiKey[0] && apiKey.length <= LIMITS.apiKey[1] && PRINTABLE_ASCII.test(apiKey)) : !configured) invalid.push("apiKey");
  const model = form.model.trim();
  if (!MODEL_ID.test(model)) invalid.push("model");
  const reviewModel = form.reviewModel.trim() || model;
  if (!MODEL_ID.test(reviewModel)) invalid.push("reviewModel");
  const timeout = integerIn(form.timeoutSeconds, LIMITS.timeout);
  if (timeout === null) invalid.push("timeoutSeconds");
  const maxOutput = integerIn(form.maxOutputTokens, LIMITS.maxOutputTokens);
  if (maxOutput === null) invalid.push("maxOutputTokens");
  const bootstraps = integerIn(form.maxBootstrapsPerRun, LIMITS.perRun);
  if (bootstraps === null) invalid.push("maxBootstrapsPerRun");
  const repairs = integerIn(form.maxRepairsPerRun, LIMITS.perRun);
  if (repairs === null) invalid.push("maxRepairsPerRun");
  const days = integerIn(form.minDaysBetweenRepairs, LIMITS.repairDays);
  if (days === null) invalid.push("minDaysBetweenRepairs");
  if (invalid.length > 0) return { body: null, invalid };
  return {
    invalid: [],
    body: {
      enabled: form.enabled,
      provider: form.provider,
      base_url: baseUrl.replace(/\/+$/, ""),
      api_key: apiKey || null,
      model,
      review_model: reviewModel,
      reasoning_effort: form.reasoningEffort || null,
      timeout_seconds: timeout!,
      max_output_tokens: maxOutput!,
      usage_policy: {
        bootstrap_enabled: form.bootstrapEnabled,
        repair_enabled: form.repairEnabled,
        scheduled_crawl_enabled: form.scheduledCrawlEnabled,
        max_bootstraps_per_run: bootstraps!,
        max_repairs_per_run: repairs!,
        min_days_between_repairs: days!,
      },
    },
  };
}

export function validBaseUrl(value: string): boolean {
  if (!value || value.length > LIMITS.baseUrlMax) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash && url.hostname.length > 0;
  } catch {
    return false;
  }
}

function integerIn(value: string, [min, max]: readonly [number, number]): number | null {
  if (!/^\d{1,6}$/.test(value.trim())) return null;
  const number = Number(value.trim());
  return number >= min && number <= max ? number : null;
}

export function loadCrawlerLlmSettings(signal?: AbortSignal): Promise<CrawlerLlmSettings> {
  return requestApi({ path: CRAWLER_LLM_SETTINGS_PATH, signal }, decodeCrawlerLlmSettings);
}

export function saveCrawlerLlmSettings(body: CrawlerLlmBody, expectedRecordVersion: number | null, idempotencyKey: string): Promise<{ readonly recordVersion: number }> {
  return requestApi({ path: CRAWLER_LLM_SETTINGS_PATH, method: "PUT", idempotencyKey, body: { ...body, expected_record_version: expectedRecordVersion } }, decodeSaveReceipt);
}

export function testCrawlerLlmSettings(body: CrawlerLlmBody): Promise<{ readonly ok: boolean; readonly code: CrawlerTestCode; readonly latencyMs: number | null }> {
  return requestApi({ path: `${CRAWLER_LLM_SETTINGS_PATH}/test`, method: "POST", body }, decodeTestResult);
}

export function decodeCrawlerLlmSettings(value: unknown): CrawlerLlmSettings {
  const row = record(value, "settings");
  if (typeof row.configured !== "boolean") invalid("settings");
  const policy = row.usage_policy === null || row.usage_policy === undefined ? null : decodePolicy(row.usage_policy);
  return Object.freeze({
    configured: row.configured as boolean,
    enabled: row.enabled === true,
    provider: oneOfOrNull(row.provider, CRAWLER_LLM_PROVIDERS, "provider"),
    baseUrl: stringOrNull(row.base_url, "base_url"),
    apiKeyLast4: stringOrNull(row.api_key_last4, "api_key_last4"),
    model: stringOrNull(row.model, "model"),
    reviewModel: stringOrNull(row.review_model, "review_model"),
    reasoningEffort: oneOfOrNull(row.reasoning_effort, CRAWLER_REASONING_EFFORTS, "reasoning_effort"),
    timeoutSeconds: integerOrNull(row.timeout_seconds, "timeout_seconds"),
    maxOutputTokens: integerOrNull(row.max_output_tokens, "max_output_tokens"),
    usagePolicy: policy,
    recordVersion: integerOrNull(row.record_version, "record_version"),
    updatedAt: stringOrNull(row.updated_at, "updated_at"),
    updatedByDisplayName: stringOrNull(row.updated_by_display_name, "updated_by_display_name"),
  });
}

function decodePolicy(value: unknown): CrawlerUsagePolicy {
  const row = record(value, "usage_policy");
  for (const key of ["bootstrap_enabled", "repair_enabled", "scheduled_crawl_enabled"]) if (typeof row[key] !== "boolean") invalid(key);
  for (const key of ["max_bootstraps_per_run", "max_repairs_per_run", "min_days_between_repairs"]) if (!Number.isSafeInteger(row[key]) || (row[key] as number) < 0) invalid(key);
  return Object.freeze({
    bootstrapEnabled: row.bootstrap_enabled as boolean,
    repairEnabled: row.repair_enabled as boolean,
    scheduledCrawlEnabled: row.scheduled_crawl_enabled as boolean,
    maxBootstrapsPerRun: row.max_bootstraps_per_run as number,
    maxRepairsPerRun: row.max_repairs_per_run as number,
    minDaysBetweenRepairs: row.min_days_between_repairs as number,
  });
}

function decodeSaveReceipt(value: unknown): { readonly recordVersion: number } {
  const row = record(value, "receipt");
  if (typeof row.settings_id !== "string" || !Number.isSafeInteger(row.record_version)) invalid("receipt");
  return { recordVersion: row.record_version as number };
}

function decodeTestResult(value: unknown): { readonly ok: boolean; readonly code: CrawlerTestCode; readonly latencyMs: number | null } {
  const row = record(value, "test");
  if (typeof row.ok !== "boolean" || !(CRAWLER_TEST_CODES as readonly unknown[]).includes(row.code)) invalid("test");
  return { ok: row.ok as boolean, code: row.code as CrawlerTestCode, latencyMs: Number.isSafeInteger(row.latency_ms) ? row.latency_ms as number : null };
}

function record(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(name);
  return value as Record<string, unknown>;
}
function stringOrNull(value: unknown, name: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") invalid(name);
  return value as string;
}
function integerOrNull(value: unknown, name: string): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || (value as number) < 0) invalid(name);
  return value as number;
}
function oneOfOrNull<const T extends readonly string[]>(value: unknown, allowed: T, name: string): T[number] | null {
  if (value === null || value === undefined) return null;
  if (!(allowed as readonly unknown[]).includes(value)) invalid(name);
  return value as T[number];
}
function invalid(name: string): never {
  throw new TypeError(`Invalid crawler LLM settings response: ${name}.`);
}

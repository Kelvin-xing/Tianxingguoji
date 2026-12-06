import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  decodeCrawlerLlmSettings, formFromSettings, validBaseUrl, validateCrawlerForm,
} from "../../../components/admin/crawler-llm-settings-client.ts";

const root = new URL("../../../", import.meta.url);
const configured = Object.freeze({
  configured: true, enabled: true, provider: "openai", base_url: "https://api.example.com", api_key_last4: "a1b2",
  model: "gpt-5.5", review_model: "gpt-5.5", reasoning_effort: "high", timeout_seconds: 90, max_output_tokens: 3000,
  usage_policy: { bootstrap_enabled: true, repair_enabled: true, scheduled_crawl_enabled: false, max_bootstraps_per_run: 10, max_repairs_per_run: 15, min_days_between_repairs: 7 },
  record_version: 3, updated_at: "2026-12-06T02:00:00.000Z", updated_by_display_name: "Karo",
});

test("decodes configured and empty settings, rejecting unknown enum values", () => {
  const settings = decodeCrawlerLlmSettings(configured);
  assert.equal(settings.apiKeyLast4, "a1b2");
  assert.equal(settings.usagePolicy?.maxRepairsPerRun, 15);
  const empty = decodeCrawlerLlmSettings({ configured: false, enabled: null, provider: null, base_url: null, api_key_last4: null, model: null,
    review_model: null, reasoning_effort: null, timeout_seconds: null, max_output_tokens: null, usage_policy: null, record_version: null, updated_at: null, updated_by_display_name: null });
  assert.equal(empty.configured, false);
  assert.throws(() => decodeCrawlerLlmSettings({ ...configured, provider: "gemini" }), TypeError);
  assert.throws(() => decodeCrawlerLlmSettings({ ...configured, api_key: "sk-secret" , configured: "yes" }), TypeError);
});

test("an existing key may be left blank; a first setup requires one", () => {
  const settings = decodeCrawlerLlmSettings(configured);
  const kept = validateCrawlerForm(formFromSettings(settings), true);
  assert.equal(kept.body?.api_key, null);
  assert.equal(kept.body?.usage_policy.min_days_between_repairs, 7);
  const first = validateCrawlerForm({ ...formFromSettings(settings), apiKey: "" }, false);
  assert.deepEqual(first.invalid, ["apiKey"]);
  const replaced = validateCrawlerForm({ ...formFromSettings(settings), apiKey: "  sk-new-key-123  " }, true);
  assert.equal(replaced.body?.api_key, "sk-new-key-123");
});

test("rejects unsafe URLs, bad model ids and out-of-range numbers field by field", () => {
  for (const bad of ["http://api.example.com", "https://user:pw@api.example.com", "https://api.example.com/?k=1", "https://api.example.com/#x", "api.example.com", `https://${"a".repeat(200)}.com`]) {
    assert.equal(validBaseUrl(bad), false, bad);
  }
  assert.equal(validBaseUrl("https://api.example.com/v1"), true);
  const form = formFromSettings(decodeCrawlerLlmSettings(configured));
  const result = validateCrawlerForm({ ...form, model: "gpt 5", timeoutSeconds: "5", maxOutputTokens: "abc", maxRepairsPerRun: "101", minDaysBetweenRepairs: "91" }, true);
  assert.deepEqual([...result.invalid].sort(), ["maxOutputTokens", "maxRepairsPerRun", "minDaysBetweenRepairs", "model", "timeoutSeconds"].sort());
  const blankReview = validateCrawlerForm({ ...form, reviewModel: " " }, true);
  assert.equal(blankReview.body?.review_model, "gpt-5.5");
  assert.equal(validateCrawlerForm({ ...form, baseUrl: "https://api.example.com/v1/" }, true).body?.base_url, "https://api.example.com/v1");
});

test("the page never shows the key, keeps one idempotency key per payload and degrades before the backend exists", async () => {
  const page = await readFile(new URL("app/(erp)/admin/crawler-ai/page.tsx", root), "utf8");
  assert.match(page, /type="password" autoComplete="new-password"/);
  assert.doesNotMatch(page, /settings\.apiKey\b(?!Last4)/);
  assert.match(page, /pending\.current\?\.payload !== payload/);
  assert.match(page, /error\.status === 404/);
  assert.match(page, /<ConfirmButton[^>]*confirmation=\{t\("crawlerUi\.confirm"\)\}/);
  const nav = await readFile(new URL("components/layout/workspace-navigation.ts", root), "utf8");
  assert.match(nav, /href: "\/admin\/crawler-ai".*capability: "school_crawler\.settings\.manage"/);
});

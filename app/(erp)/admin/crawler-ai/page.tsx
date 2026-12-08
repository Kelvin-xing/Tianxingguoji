'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import {
  CRAWLER_LLM_PROVIDERS, CRAWLER_REASONING_EFFORTS, LIMITS,
  formFromSettings, loadCrawlerLlmSettings, saveCrawlerLlmSettings, testCrawlerLlmSettings, validateCrawlerForm,
  type CrawlerFormField, type CrawlerLlmForm, type CrawlerLlmSettings, type CrawlerTestCode,
} from "@/components/admin/crawler-llm-settings-client";
import { copy, type Copy } from "@/components/ui/copy";
import { formatHkDateTime } from "@/components/ui/format-date";
import {
  Button, Card, ConfirmButton, CopyText, DataList, FieldInput, Input, Notice, Page, PageHeader, Select, StateNotice, Tag,
} from "@/components/ui/standard";
import { ApiClientError } from "@/lib/api/client";

type LoadState = "loading" | "ready" | "denied" | "unavailable" | "error";
type Message = { readonly text: Copy; readonly warning: boolean };

/** Founder-only settings the school crawler reads at the start of each run (BR-051 v74). */
export default function CrawlerAiSettingsPage() {
  const { t } = useTranslation();
  const [state, setState] = useState<LoadState>("loading");
  const [settings, setSettings] = useState<CrawlerLlmSettings | null>(null);
  const [form, setForm] = useState<CrawlerLlmForm | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [invalid, setInvalid] = useState<readonly CrawlerFormField[]>([]);
  const [message, setMessage] = useState<Message | null>(null);
  const [testResult, setTestResult] = useState<{ readonly ok: boolean; readonly code: CrawlerTestCode; readonly latencyMs: number | null } | null>(null);
  // One key per submitted payload, so pressing save again after a lost response does not save twice.
  const pending = useRef<{ readonly payload: string; readonly key: string } | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    loadCrawlerLlmSettings(signal)
      .then((value) => {
        if (signal?.aborted) return;
        setSettings(value);
        setForm(formFromSettings(value));
        setState("ready");
      })
      .catch((error: unknown) => {
        if (signal?.aborted) return;
        setState(loadStateFor(error));
      });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => load(controller.signal));
    return () => controller.abort();
  }, [load]);

  function update<K extends keyof CrawlerLlmForm>(key: K, value: CrawlerLlmForm[K]) {
    setForm(current => current ? { ...current, [key]: value } : current);
    setInvalid(current => current.filter(field => field !== key));
    setMessage(null);
    setTestResult(null);
  }

  function startEditing() {
    if (settings) setForm(formFromSettings(settings));
    setInvalid([]);
    setMessage(null);
    setTestResult(null);
    setEditing(true);
  }

  function cancel() {
    if (settings) setForm(formFromSettings(settings));
    pending.current = null;
    setInvalid([]);
    setMessage(null);
    setTestResult(null);
    setEditing(false);
  }

  function checked() {
    if (!form || !settings) return null;
    const result = validateCrawlerForm(form, settings.configured);
    setInvalid(result.invalid);
    if (!result.body) setMessage({ text: copy("crawlerUi.invalid"), warning: true });
    return result.body;
  }

  async function runTest() {
    const body = checked();
    if (!body) return;
    setBusy("test");
    setMessage(null);
    setTestResult(null);
    try {
      setTestResult(await testCrawlerLlmSettings(body));
    } catch (error) {
      setMessage({ text: mutationMessage(error, "test"), warning: true });
      if (isDenied(error)) setState("denied");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const body = checked();
    if (!body || !settings) return;
    const payload = JSON.stringify([body, settings.recordVersion]);
    if (pending.current?.payload !== payload) pending.current = { payload, key: `crawler-llm-${crypto.randomUUID()}` };
    setBusy("save");
    setMessage(null);
    try {
      await saveCrawlerLlmSettings(body, settings.recordVersion, pending.current.key);
      pending.current = null;
      const refreshed = await loadCrawlerLlmSettings();
      setSettings(refreshed);
      setForm(formFromSettings(refreshed));
      setEditing(false);
      setTestResult(null);
      setMessage({ text: copy("crawlerUi.saved"), warning: false });
    } catch (error) {
      if (error instanceof ApiClientError && (error.code === "STALE_VERSION" || error.code === "CONFLICT")) {
        pending.current = null;
        setMessage({ text: copy("crawlerUi.stale"), warning: true });
        setEditing(false);
        load();
      } else if (isDenied(error)) {
        pending.current = null;
        setState("denied");
      } else if (error instanceof ApiClientError && ["VALIDATION_FAILED", "INVALID_REQUEST"].includes(error.code)) {
        pending.current = null;
        setMessage({ text: copy("crawlerUi.invalid"), warning: true });
      } else {
        // Unknown outcome: keep the key so saving again cannot apply twice.
        setMessage({ text: copy("crawlerUi.unknown"), warning: true });
      }
    } finally {
      setBusy(null);
    }
  }

  const locked = busy !== null;
  const bad = (field: CrawlerFormField) => invalid.includes(field) ? true : undefined;

  return <Page>
    <PageHeader title={t("crawlerUi.title")} description={t("crawlerUi.description")} />
    {state === "loading" && <StateNotice title={t("crawlerUi.loading")} detail={t("crawlerUi.wait")} />}
    {state === "denied" && <StateNotice warning title={t("crawlerUi.denied")} detail={t("crawlerUi.deniedDetail")} />}
    {state === "unavailable" && <StateNotice title={t("crawlerUi.unavailable")} detail={t("crawlerUi.unavailableDetail")} onRetry={() => { setState("loading"); load(); }} />}
    {state === "error" && <StateNotice warning title={t("crawlerUi.loadFailed")} detail={t("crawlerUi.retryLater")} onRetry={() => { setState("loading"); load(); }} />}

    {state === "ready" && settings && form ? <>
      {message && !editing && <Notice warning={message.warning}><CopyText value={message.text} /></Notice>}

      {!editing && !settings.configured && <Card title={t("crawlerUi.connection")}>
        <div className="ui-row"><Tag tone="warning">{t("crawlerUi.status.notConfigured")}</Tag></div>
        <p className="ui-muted">{t("crawlerUi.notConfiguredDetail")}</p>
        <Button variant="primary" className="ui-fit" onClick={startEditing}>{t("crawlerUi.start")}</Button>
      </Card>}

      {!editing && settings.configured && <>
        <Card title={t("crawlerUi.connection")} action={<Button variant="text" onClick={startEditing}>{t("crawlerUi.edit")}</Button>}>
          <div className="ui-row"><Tag tone={settings.enabled ? "primary" : "warning"}>{t(settings.enabled ? "crawlerUi.status.enabled" : "crawlerUi.status.disabled")}</Tag></div>
          <DataList items={[
            { label: t("crawlerUi.field.provider"), value: settings.provider ? t(`crawlerUi.provider.${settings.provider}`) : "—" },
            { label: t("crawlerUi.field.baseUrl"), value: <span className="ui-value">{settings.baseUrl ?? "—"}</span> },
            { label: t("crawlerUi.field.apiKey"), value: settings.apiKeyLast4 ? t("crawlerUi.keyMasked", { last4: settings.apiKeyLast4 }) : "—" },
            { label: t("crawlerUi.field.model"), value: <span className="ui-value">{settings.model ?? "—"}</span> },
            { label: t("crawlerUi.field.reviewModel"), value: <span className="ui-value">{settings.reviewModel ?? "—"}</span> },
            { label: t("crawlerUi.field.reasoningEffort"), value: settings.reasoningEffort ? t(`crawlerUi.effort.${settings.reasoningEffort}`) : t("crawlerUi.effort.default") },
            { label: t("crawlerUi.field.timeoutSeconds"), value: settings.timeoutSeconds === null ? "—" : t("crawlerUi.seconds", { count: settings.timeoutSeconds }) },
            { label: t("crawlerUi.field.maxOutputTokens"), value: settings.maxOutputTokens ?? "—" },
          ]} />
          {/* Tests the saved settings: the form's key is blank here, so the server uses the stored key. */}
          <TestResult result={testResult} />
          <div className="ui-actions">
            <Button disabled={locked} aria-busy={busy === "test"} onClick={() => void runTest()}>{busy === "test" ? t("crawlerUi.testing") : t("crawlerUi.testButton")}</Button>
          </div>
        </Card>
        {settings.usagePolicy && <Card title={t("crawlerUi.usage")}>
          <DataList items={[
            { label: t("crawlerUi.field.bootstrap"), value: settings.usagePolicy.bootstrapEnabled ? t("crawlerUi.perRun", { count: settings.usagePolicy.maxBootstrapsPerRun }) : t("crawlerUi.notAllowed") },
            { label: t("crawlerUi.field.repair"), value: settings.usagePolicy.repairEnabled ? t("crawlerUi.perRun", { count: settings.usagePolicy.maxRepairsPerRun }) : t("crawlerUi.notAllowed") },
            { label: t("crawlerUi.field.minDaysBetweenRepairs"), value: t("crawlerUi.days", { count: settings.usagePolicy.minDaysBetweenRepairs }) },
            { label: t("crawlerUi.field.scheduledCrawl"), value: t(settings.usagePolicy.scheduledCrawlEnabled ? "crawlerUi.allowed" : "crawlerUi.notAllowed") },
          ]} />
        </Card>}
        <p className="ui-muted">{t("crawlerUi.whenApplied")}</p>
        {settings.updatedAt && <p className="ui-muted">{t("crawlerUi.updated", { time: formatHkDateTime(settings.updatedAt), name: settings.updatedByDisplayName ?? "—" })}</p>}
      </>}

      {editing && <Card title={t("crawlerUi.editTitle")} editing>
        <div className="ui-stack">
          <Toggle label={t("crawlerUi.field.enabled")} hint={t("crawlerUi.enabledHint")} checked={form.enabled} disabled={locked} onChange={value => update("enabled", value)} />
          <Select label={t("crawlerUi.field.provider")} value={form.provider} disabled={locked} onChange={event => update("provider", event.target.value as CrawlerLlmForm["provider"])}>
            {CRAWLER_LLM_PROVIDERS.map(provider => <option key={provider} value={provider}>{t(`crawlerUi.provider.${provider}`)}</option>)}
          </Select>
          <Input label={t("crawlerUi.field.baseUrl")} type="url" inputMode="url" autoComplete="off" spellCheck={false} maxLength={LIMITS.baseUrlMax}
            placeholder="https://api.example.com" aria-invalid={bad("baseUrl")} value={form.baseUrl} disabled={locked} onChange={event => update("baseUrl", event.target.value)} />
          <Hint show={bad("baseUrl")} text={t("crawlerUi.hint.baseUrl")} />
          <Input label={t("crawlerUi.field.apiKey")} type="password" autoComplete="new-password" spellCheck={false} maxLength={LIMITS.apiKey[1]}
            placeholder={settings.configured && settings.apiKeyLast4 ? t("crawlerUi.keyKeep", { last4: settings.apiKeyLast4 }) : ""} aria-invalid={bad("apiKey")}
            value={form.apiKey} disabled={locked} onChange={event => update("apiKey", event.target.value)} />
          <p className="ui-muted">{t(settings.configured ? "crawlerUi.hint.apiKeyKeep" : "crawlerUi.hint.apiKeyNew")}</p>
          <div className="ui-grid">
            <Input label={t("crawlerUi.field.model")} autoComplete="off" spellCheck={false} maxLength={100} aria-invalid={bad("model")} value={form.model} disabled={locked} onChange={event => update("model", event.target.value)} />
            <Input label={t("crawlerUi.field.reviewModel")} autoComplete="off" spellCheck={false} maxLength={100} placeholder={t("crawlerUi.sameAsModel")} aria-invalid={bad("reviewModel")} value={form.reviewModel} disabled={locked} onChange={event => update("reviewModel", event.target.value)} />
          </div>
          <Hint show={bad("model") || bad("reviewModel")} text={t("crawlerUi.hint.model")} />
          <div className="ui-grid">
            <Select label={t("crawlerUi.field.reasoningEffort")} value={form.reasoningEffort} disabled={locked} onChange={event => update("reasoningEffort", event.target.value as CrawlerLlmForm["reasoningEffort"])}>
              <option value="">{t("crawlerUi.effort.default")}</option>
              {CRAWLER_REASONING_EFFORTS.map(effort => <option key={effort} value={effort}>{t(`crawlerUi.effort.${effort}`)}</option>)}
            </Select>
            <Input label={t("crawlerUi.field.timeoutSeconds")} inputMode="numeric" aria-invalid={bad("timeoutSeconds")} value={form.timeoutSeconds} disabled={locked} onChange={event => update("timeoutSeconds", event.target.value)} />
            <Input label={t("crawlerUi.field.maxOutputTokens")} inputMode="numeric" aria-invalid={bad("maxOutputTokens")} value={form.maxOutputTokens} disabled={locked} onChange={event => update("maxOutputTokens", event.target.value)} />
          </div>
          <Hint show={bad("timeoutSeconds")} text={t("crawlerUi.hint.range", { label: t("crawlerUi.field.timeoutSeconds"), min: LIMITS.timeout[0], max: LIMITS.timeout[1] })} />
          <Hint show={bad("maxOutputTokens")} text={t("crawlerUi.hint.range", { label: t("crawlerUi.field.maxOutputTokens"), min: LIMITS.maxOutputTokens[0], max: LIMITS.maxOutputTokens[1] })} />

          <h3 className="ui-card-title">{t("crawlerUi.usage")}</h3>
          <p className="ui-muted">{t("crawlerUi.usageHint")}</p>
          <Toggle label={t("crawlerUi.field.bootstrap")} checked={form.bootstrapEnabled} disabled={locked} onChange={value => update("bootstrapEnabled", value)} />
          {form.bootstrapEnabled && <Input label={t("crawlerUi.field.maxBootstrapsPerRun")} inputMode="numeric" aria-invalid={bad("maxBootstrapsPerRun")} value={form.maxBootstrapsPerRun} disabled={locked} onChange={event => update("maxBootstrapsPerRun", event.target.value)} />}
          <Hint show={bad("maxBootstrapsPerRun")} text={t("crawlerUi.hint.range", { label: t("crawlerUi.field.maxBootstrapsPerRun"), min: LIMITS.perRun[0], max: LIMITS.perRun[1] })} />
          <Toggle label={t("crawlerUi.field.repair")} checked={form.repairEnabled} disabled={locked} onChange={value => update("repairEnabled", value)} />
          {form.repairEnabled && <div className="ui-grid">
            <Input label={t("crawlerUi.field.maxRepairsPerRun")} inputMode="numeric" aria-invalid={bad("maxRepairsPerRun")} value={form.maxRepairsPerRun} disabled={locked} onChange={event => update("maxRepairsPerRun", event.target.value)} />
            <Input label={t("crawlerUi.field.minDaysBetweenRepairs")} inputMode="numeric" aria-invalid={bad("minDaysBetweenRepairs")} value={form.minDaysBetweenRepairs} disabled={locked} onChange={event => update("minDaysBetweenRepairs", event.target.value)} />
          </div>}
          <Hint show={bad("maxRepairsPerRun")} text={t("crawlerUi.hint.range", { label: t("crawlerUi.field.maxRepairsPerRun"), min: LIMITS.perRun[0], max: LIMITS.perRun[1] })} />
          <Hint show={bad("minDaysBetweenRepairs")} text={t("crawlerUi.hint.range", { label: t("crawlerUi.field.minDaysBetweenRepairs"), min: LIMITS.repairDays[0], max: LIMITS.repairDays[1] })} />
          <Toggle label={t("crawlerUi.field.scheduledCrawl")} hint={t("crawlerUi.scheduledHint")} checked={form.scheduledCrawlEnabled} disabled={locked} onChange={value => update("scheduledCrawlEnabled", value)} />

          <TestResult result={testResult} />
          {message && <Notice warning={message.warning}><CopyText value={message.text} /></Notice>}
          <div className="ui-actions">
            <Button disabled={locked} onClick={cancel}>{t("ui.cancel")}</Button>
            <Button disabled={locked} aria-busy={busy === "test"} onClick={() => void runTest()}>{busy === "test" ? t("crawlerUi.testing") : t("crawlerUi.testButton")}</Button>
            <ConfirmButton variant="primary" disabled={locked} confirmation={t("crawlerUi.confirm")}
              confirmationDetail={<p className="ui-value">{form.model || "—"} · {form.baseUrl || "—"}</p>}
              onClick={() => void save()}>{busy === "save" ? t("crawlerUi.saving") : t("crawlerUi.save")}</ConfirmButton>
          </div>
        </div>
      </Card>}
    </> : null}
  </Page>;
}

function Toggle({ label, hint, checked, disabled, onChange }: { readonly label: string; readonly hint?: string; readonly checked: boolean; readonly disabled: boolean; readonly onChange: (value: boolean) => void }) {
  return <label className={`ui-choice-card ${checked ? "selected" : ""}`}>
    <FieldInput type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span className="ui-choice-copy"><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
  </label>;
}

function TestResult({ result }: { readonly result: { readonly ok: boolean; readonly code: CrawlerTestCode; readonly latencyMs: number | null } | null }) {
  const { t } = useTranslation();
  if (!result) return null;
  return <Notice warning={!result.ok}>
    {result.ok ? t("crawlerUi.test.ok", { ms: result.latencyMs ?? "—" }) : t(`crawlerUi.test.${result.code}`)}
  </Notice>;
}

function Hint({ show, text }: { readonly show: boolean | undefined; readonly text: ReactNode }) {
  return show ? <p className="ui-muted" role="alert">{text}</p> : null;
}

function isDenied(error: unknown): boolean {
  return error instanceof ApiClientError && (error.code === "FORBIDDEN" || error.code === "UNAUTHENTICATED" || [401, 403].includes(error.status));
}

function loadStateFor(error: unknown): LoadState {
  if (isDenied(error)) return "denied";
  // 404 means the backend route is not deployed yet.
  if (error instanceof ApiClientError && (error.code === "SERVICE_UNAVAILABLE" || error.status === 404 || error.status === 503)) return "unavailable";
  return "error";
}

function mutationMessage(error: unknown, action: "test"): Copy {
  if (error instanceof ApiClientError && error.status === 429) return copy(`crawlerUi.${action}.rateLimited`);
  if (error instanceof ApiClientError && ["VALIDATION_FAILED", "INVALID_REQUEST"].includes(error.code)) return copy("crawlerUi.invalid");
  return copy(`crawlerUi.${action}.failed`);
}

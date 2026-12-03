'use client'

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button, Input, Notice } from "@/components/ui/standard";

/**
 * Reads the one-use reset token from the URL fragment (it never reaches server logs),
 * removes it from the address bar, and posts it with the new password.
 *
 * The token is also kept for this tab only (sessionStorage, until it expires) so that after
 * a "password" or "service_unavailable" error the form can be retried without reopening
 * the email. A dead link or a finished reset clears it.
 */
const TOKEN_KEY = "erp_reset_token";
const TOKEN_PATTERN = /^v1\.[A-Za-z0-9._-]+$/;
const TOKEN_MAX_AGE_MS = 30 * 60 * 1000;

function keepToken(token: string): void {
  try { window.sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, at: Date.now() })); } catch { /* retry needs the email link again */ }
}
function keptToken(): string | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(TOKEN_KEY) ?? "null") as { token?: unknown; at?: unknown } | null;
    if (!value || typeof value.token !== "string" || typeof value.at !== "number") return null;
    if (Date.now() - value.at > TOKEN_MAX_AGE_MS || !TOKEN_PATTERN.test(value.token)) return null;
    return value.token;
  } catch {
    return null;
  }
}
export function forgetResetToken(): void {
  try { window.sessionStorage.removeItem(TOKEN_KEY); } catch { /* nothing kept */ }
}
export function PasswordResetForm() {
  useTranslation();
  const [credential, setCredential] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (fromLink) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    const fresh = fromLink && TOKEN_PATTERN.test(fromLink) ? fromLink : null;
    if (fresh) keepToken(fresh);
    const token = fresh ?? keptToken();
    const timer = window.setTimeout(() => setCredential(token ?? ""), 0);
    return () => window.clearTimeout(timer);
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("password_confirmation")) {
      event.preventDefault();
      setMismatch(true);
      return;
    }
    if (locked.current) {
      event.preventDefault();
      return;
    }
    locked.current = true;
    setMismatch(false);
    setPending(true);
  }

  if (credential === null) return <p className="ui-muted" role="status">{i18n.t("loginUi.reset.reading")}</p>;
  if (credential === "") return <Notice warning>{i18n.t("loginUi.reset.badLink")}</Notice>;

  return (
    <form action="/api/v1/auth/password-reset-completions" method="post" encType="application/x-www-form-urlencoded" className="ui-stack" onSubmit={handleSubmit}>
      <input type="hidden" name="reset_credential" value={credential} />
      <Input label={i18n.t("loginUi.reset.password")} id="password" name="password" type="password" minLength={8} maxLength={256} autoComplete="new-password" required />
      <Input label={i18n.t("loginUi.reset.confirmPassword")} id="password_confirmation" name="password_confirmation" type="password" minLength={8} maxLength={256} autoComplete="new-password" required />
      <p className="ui-muted">{i18n.t("loginUi.reset.hint")}</p>
      {mismatch ? <Notice warning>{i18n.t("loginUi.reset.error.password")}</Notice> : null}
      <Button className="ui-full" type="submit" variant="primary" disabled={pending} aria-busy={pending}>
        {pending ? i18n.t("loginUi.reset.saving") : i18n.t("loginUi.reset.submit")}
      </Button>
    </form>
  );
}

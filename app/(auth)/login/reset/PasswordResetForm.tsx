'use client'

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button, Input, Notice } from "@/components/ui/standard";

/**
 * Reads the one-use reset token from the URL fragment (it never reaches server logs),
 * removes it from the address bar, and posts it with the new password.
 */
export function PasswordResetForm() {
  useTranslation();
  const [credential, setCredential] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState(false);
  const [pending, setPending] = useState(false);
  const locked = useRef(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("token");
    const timer = window.setTimeout(() => {
      setCredential(token && /^v1\.[A-Za-z0-9._-]+$/.test(token) ? token : "");
    }, 0);
    if (token) window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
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

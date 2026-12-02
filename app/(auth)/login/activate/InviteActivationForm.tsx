'use client'

import { Button, Input, Notice } from "@/components/ui/standard";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from 'react'

export function InviteActivationForm() {
  useTranslation();
  const [credential, setCredential] = useState<string | null>(null)

  useEffect(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token')
    const timer = window.setTimeout(() => {
      setCredential(token && /^v1\.[A-Za-z0-9._-]+$/.test(token) ? token : '')
    }, 0)
    if (token) window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    return () => window.clearTimeout(timer)
  }, [])

  if (credential === null) return <p className="ui-muted" role="status">{i18n.t("loginUi.activate.reading")}</p>
  if (credential === '') return <Notice warning>{i18n.t("loginUi.activate.badLink")}</Notice>

  return <form action="/api/v1/auth/invite-activations" method="post" className="ui-stack">
    <input type="hidden" name="activation_credential" value={credential} />
    <Input label={i18n.t("loginUi.activate.nickname")} id="display_name" name="display_name" type="text" maxLength={100} autoComplete="nickname" required />
    <Input label={i18n.t("loginUi.activate.password")} id="password" name="password" type="password" minLength={8} maxLength={256} autoComplete="new-password" required />
    <Input label={i18n.t("loginUi.activate.confirmPassword")} id="password_confirmation" name="password_confirmation" type="password" minLength={8} maxLength={256} autoComplete="new-password" required />
    <Button className="ui-full" type="submit" variant="primary">{i18n.t("loginUi.activate.submit")}</Button>
  </form>
}

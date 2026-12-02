'use client'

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

  if (credential === null) return <p className="section-detail">{i18n.t("loginUi.activate.reading")}</p>
  if (credential === '') return <p className="form-error" role="alert">{i18n.t("loginUi.activate.badLink")}</p>

  return <form action="/api/v1/auth/invite-activations" method="post" className="space-y-4">
    <input type="hidden" name="activation_credential" value={credential} />
    <label className="block text-sm font-medium" htmlFor="display_name">{i18n.t("loginUi.activate.nickname")}</label>
    <input className="w-full" id="display_name" name="display_name" type="text" maxLength={100} autoComplete="nickname" required />
    <label className="block text-sm font-medium" htmlFor="password">{i18n.t("loginUi.activate.password")}</label>
    <input className="w-full" id="password" name="password" type="password" minLength={8} maxLength={256} autoComplete="new-password" required />
    <label className="block text-sm font-medium" htmlFor="password_confirmation">{i18n.t("loginUi.activate.confirmPassword")}</label>
    <input className="w-full" id="password_confirmation" name="password_confirmation" type="password" minLength={8} maxLength={256} autoComplete="new-password" required />
    <button className="primary-button w-full justify-center" type="submit">{i18n.t("loginUi.activate.submit")}</button>
  </form>
}

'use client'

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { FormEvent, useState } from 'react'
import { useRouter } from 'next/navigation'
import { redeemPortalAccess } from '@/components/portal/f5-client'
import { useLangToggle } from '@/lib/i18n-provider'

type AccessState = 'empty' | 'loading' | 'denied' | 'expired' | 'unavailable'

export default function PortalAccessPage() {
  useTranslation();
  const toggleLanguage = useLangToggle()
  const router = useRouter()
  const [accessKey, setAccessKey] = useState('')
  const [state, setState] = useState<AccessState>('empty')

  async function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setState('loading')
    try {
      await redeemPortalAccess(accessKey)
      setAccessKey('')
      return router.replace('/portal/workspace')
    } catch (error) { setState(error instanceof Error && 'status' in error && (error as {status?: number}).status === 401 ? 'expired' : 'unavailable') }
  }

  return (
    <main className="portal-shell">
      <section className="portal-panel" aria-labelledby="portal-access-title">
        <div className="portal-language"><button type="button" className="portal-secondary" onClick={toggleLanguage}>{i18n.t("common.lang_toggle")}</button></div>
        <p className="portal-mark">{i18n.t("portalUi.access.mark")}</p>
        <h1 id="portal-access-title">{i18n.t("portalUi.access.title")}</h1>
        <p className="portal-muted">{i18n.t("portalUi.access.description")}</p>
        <form onSubmit={redeem} className="portal-form">
          <label htmlFor="portal-access-key">{i18n.t("portalUi.access.key")}</label>
          <input id="portal-access-key" type="password" autoComplete="off" required minLength={64} maxLength={512} value={accessKey} onChange={(event) => setAccessKey(event.target.value)} />
          <button type="submit" disabled={state === 'loading'}>{state === 'loading' ? i18n.t("portalUi.access.verifying") : i18n.t("portalUi.access.enter")}</button>
        </form>
        <div aria-live="polite" className="portal-state">
          {state === 'expired' && i18n.t("portalUi.access.expired")}
          {state === 'denied' && i18n.t("portalUi.access.denied")}
          {state === 'unavailable' && i18n.t("portalUi.access.unavailable")}
        </div>
      </section>
    </main>
  )
}

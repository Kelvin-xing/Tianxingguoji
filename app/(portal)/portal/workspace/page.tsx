'use client'

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { getPortalWorkspace, logoutPortal, type PortalWorkspaceDto } from '@/components/portal/f5-client'
import { useLangToggle } from '@/lib/i18n-provider'

type ViewState = 'loading' | 'empty' | 'denied' | 'expired' | 'unavailable' | 'ready'
type Workspace = PortalWorkspaceDto

export default function PortalWorkspacePage() {
  useTranslation();
  const toggleLanguage = useLangToggle()
  const router = useRouter()
  const [state, setState] = useState<ViewState>('loading')
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  useEffect(() => {
      const controller = new AbortController()
      getPortalWorkspace()
        .then((value) => {
        setWorkspace(value)
        setState(value.schools.length + value.action_items.length + value.messages.length === 0 ? 'empty' : 'ready')
      }).catch((error) => { if (!controller.signal.aborted) setState(error instanceof Error && 'status' in error && (error as {status?: number}).status === 401 ? 'expired' : 'unavailable') })
    return () => controller.abort()
  }, [])

  async function signOut() { await logoutPortal(); router.replace('/portal/access') }
  if (state !== 'ready' && state !== 'empty') return <PortalState state={state} />
  if (!workspace) return <PortalState state="unavailable" />
  return (
    <main className="portal-shell portal-workspace">
      <header className="portal-workspace-header"><div><p className="portal-mark">{i18n.t("portalUi.progress")}</p><h1>{stageLabel(workspace.stage)}</h1><p className="portal-muted">{i18n.t("portalUi.updatedAt")}{formatDate(workspace.updated_at)}</p></div><div className="portal-actions"><button type="button" className="portal-secondary" onClick={toggleLanguage}>{i18n.t("common.lang_toggle")}</button><button className="portal-secondary" onClick={signOut}>{i18n.t("portalUi.signOut")}</button></div></header>
      {state === 'empty' && <section className="portal-panel"><h2>{i18n.t("portalUi.noUpdates")}</h2><p className="portal-muted">{i18n.t("portalUi.noUpdatesDetail")}</p></section>}
      <section className="portal-grid">
        <PortalList title={i18n.t("portalUi.schools")} items={workspace.schools.map((item) => `${item.name} · ${statusLabel(item.status)}`)} />
        <PortalList title={i18n.t("portalUi.actionItems")} items={workspace.action_items.map((item) => `${item.title}${item.deadline ? ` · ${formatDate(item.deadline)}` : ''} · ${item.completed ? i18n.t("portalUi.completed") : i18n.t("portalUi.status.pending")}`)} />
        <PortalList title={i18n.t("portalUi.messages")} items={workspace.messages.map((item) => `${item.body} · ${formatDate(item.published_at)}`)} />
      </section>
    </main>
  )
}

function PortalState({ state }: { state: Exclude<ViewState, 'ready' | 'empty'> }) { const copy = { loading: i18n.t("portalUi.state.loading"), denied: i18n.t("portalUi.state.denied"), expired: i18n.t("portalUi.state.expired"), unavailable: i18n.t("portalUi.state.unavailable") }[state]; return <main className="portal-shell"><section className="portal-panel" aria-live="polite"><h1>{copy}</h1>{state === 'expired' && <a href="/portal/access">{i18n.t("portalUi.backToAccess")}</a>}</section></main> }
function PortalList({ title, items }: { title: string; items: string[] }) { return <section className="portal-panel"><h2>{title}</h2>{items.length === 0 ? <p className="portal-muted">{i18n.t("portalUi.noItems")}</p> : <ul className="portal-list">{items.map((item) => <li key={item}>{item}</li>)}</ul>}</section> }
function formatDate(value: string) { return new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-GB' : 'zh-HK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Hong_Kong' }).format(new Date(value)) }

function stageLabel(value: string): string {
  const labels: Readonly<Record<string, string>> = {
    signed: i18n.t("portalUi.stage.signed"), background_collection: i18n.t("portalUi.stage.background_collection"), school_selection_confirmed: i18n.t("portalUi.stage.school_selection_confirmed"),
    interview_preparation: i18n.t("portalUi.stage.interview_preparation"), application_in_progress: i18n.t("portalUi.stage.application_in_progress"), application_submitted: i18n.t("portalUi.stage.application_submitted"),
    awaiting_result: i18n.t("portalUi.stage.awaiting_result"), offer_confirmed: i18n.t("portalUi.stage.offer_confirmed"), closed: i18n.t("portalUi.stage.closed"),
  }
  return labels[value] ?? (/[\u3400-\u9fff]/.test(value) ? value : i18n.t("portalUi.progress"))
}

function statusLabel(value: string): string {
  const labels: Readonly<Record<string, string>> = {
    candidate: i18n.t("portalUi.status.candidate"), preparing: i18n.t("portalUi.status.preparing"), submitted: i18n.t("portalUi.status.submitted"), interview: i18n.t("portalUi.status.interview"),
    accepted: i18n.t("portalUi.status.accepted"), rejected: i18n.t("portalUi.status.rejected"), pending: i18n.t("portalUi.status.pending"), in_progress: i18n.t("portalUi.status.in_progress"),
  }
  return labels[value] ?? (/[\u3400-\u9fff]/.test(value) ? value : i18n.t("portalUi.status.in_progress"))
}

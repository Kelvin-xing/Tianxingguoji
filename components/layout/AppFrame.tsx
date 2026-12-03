'use client'

import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSelectedLayoutSegment } from 'next/navigation'
import { useEffect, useState } from 'react'

import '@/components/ui/standard.css'
import { TopBar } from '@/components/layout/TopBar'
import { Card, Notice, Button, StatePage } from '@/components/ui/standard'
import { ApiClientError, requestApi } from '@/lib/api/client'
import {
  capabilityForPath,
  defaultWorkspacePath,
  decodeWorkspaceAuth,
  hasWorkspaceCapability,
  isReleaseOneInternalRole,
  pageTitleKeyForPath,
  type WorkspaceAuthDto,
} from '@/components/layout/workspace-navigation'
import { rememberReturnPath, takeReturnPath } from '@/components/layout/return-path'

type AuthState =
  | { readonly status: 'checking' }
  | { readonly status: 'authenticated'; readonly auth: WorkspaceAuthDto }
  | { readonly status: 'unauthenticated' }
  | { readonly status: 'unavailable'; readonly requestId: string | null }

const EXCLUDED_INTERNAL_PREFIXES = ['/platform/billing']

export function AppFrame({ children }: { readonly children: ReactNode }) {
  const { t, i18n } = useTranslation()
  const pathname = usePathname()
  const router = useRouter()
  // Next 16 resolves unmatched URLs to this synthetic segment, independently
  // of the requested pathname. The root has its own server session check.
  const isNotFound = useSelectedLayoutSegment() === '/_not-found'
  const isRootLanding = pathname === '/'
  const isPublic = pathname === '/login' || pathname.startsWith('/login/') || pathname.startsWith('/auth')
  const isExternalPortal = pathname === '/portal' || pathname.startsWith('/portal/')
  const bypassAuth = isRootLanding || isNotFound || isPublic || isExternalPortal
  // Only the first check shows the full-page state. Later checks on navigation
  // run in the background so the top bar and page are not torn down per click;
  // they still sign out on 401 and refresh capabilities.
  const [authState, setAuthState] = useState<AuthState>({ status: 'checking' })

  // The tab title follows the section and the chosen language,
  // e.g. "Students and guardians · Tianxing Education".
  useEffect(() => {
    const key = pageTitleKeyForPath(pathname)
    const brand = t('ui.brand')
    document.title = key ? `${t(key)} · ${brand}` : brand
  }, [pathname, t, i18n.language])

  useEffect(() => {
    if (bypassAuth) return

    const controller = new AbortController()
    requestApi({ path: '/api/v1/auth/me', signal: controller.signal }, decodeWorkspaceAuth)
      .then((auth) => {
        setAuthState({ status: 'authenticated', auth })
        // The server root page owns the authenticated landing redirect.
        // Do not race a second client redirect while its RSC tree is resolving.
        // After signing in again, go back to the page where the session expired.
        const back = takeReturnPath()
        if (back && back !== `${pathname}${window.location.search}`) router.replace(back)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiClientError && (error.status === 401 || error.code === 'UNAUTHENTICATED')) {
          setAuthState({ status: 'unauthenticated' })
          rememberReturnPath(`${pathname}${window.location.search}`)
          router.replace('/login')
          return
        }
        const requestId = error instanceof ApiClientError ? error.requestId : null
        // Only a transient failure (network, 5xx, rate limit) after a good check
        // keeps the signed-in page. A definite refusal such as 403 always
        // replaces it, so a revoked account never keeps the old shell.
        const transient = !(error instanceof ApiClientError) || error.status >= 500 || error.status === 429
        setAuthState((current) => transient && current.status === 'authenticated' ? current : { status: 'unavailable', requestId })
      })
    return () => controller.abort()
  }, [bypassAuth, pathname, router])

  if (isRootLanding || isNotFound || isPublic || isExternalPortal) return <main className="min-h-screen">{children}</main>

  if (authState.status === 'checking') {
    return <StatePage><ShellState title={t('shellState.checking')} detail={t('shellState.checkingDetail')} /></StatePage>
  }
  if (authState.status === 'unauthenticated') {
    return <StatePage><ShellState warning title={t('shellState.expired')} detail={t('shellState.expiredDetail')} action={<Link className="ui-button ui-primary" href="/login">{t('shellState.login')}</Link>} /></StatePage>
  }
  if (authState.status === 'unavailable') {
    return <StatePage><ShellState warning title={t('shellState.unavailable')} detail={t('shellState.unavailableDetail')} requestId={authState.requestId} onRetry={() => window.location.reload()} /></StatePage>
  }

  const auth = authState.auth
  if (!isReleaseOneInternalRole(auth.role)) {
    return <StatePage><ShellState warning title={t('shellState.noWorkspace')} detail={t('shellState.noWorkspaceDetail')} action={<Link className="ui-button ui-primary" href="/login">{t('shellState.login')}</Link>} /></StatePage>
  }
  if (EXCLUDED_INTERNAL_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return <StatePage><ShellState warning title={t('shellState.excluded')} detail={t('shellState.excludedDetail')} action={<Link className="ui-button ui-primary" href={defaultWorkspacePath(auth.capabilities)}>{t('shellState.back')}</Link>} /></StatePage>
  }

  const requiredCapability = capabilityForPath(pathname)
  if (requiredCapability && !hasWorkspaceCapability(auth.capabilities, requiredCapability)) {
    return <StatePage><ShellState warning title={t('shellState.denied')} detail={t('shellState.deniedDetail')} action={<Link className="ui-button ui-secondary" href={defaultWorkspacePath(auth.capabilities)}>{t('shellState.back')}</Link>} /></StatePage>
  }

  return (
    <div className="ui-shell">
      <TopBar auth={auth} />
      <main className="ui-content">{children}</main>
    </div>
  )
}

function ShellState({ title, detail, warning = false, action, requestId, onRetry }: {
  title: string; detail: string; warning?: boolean; action?: ReactNode; requestId?: string | null; onRetry?: () => void;
}) {
  const { t } = useTranslation()
  return <Card title={title}><Notice warning={warning}>{detail}</Notice>
    {requestId && <p className="ui-muted">{requestId}</p>}
    {action}{onRetry && <Button onClick={onRetry}>{t('shellState.retry')}</Button>}
  </Card>
}

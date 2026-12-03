import { Card, Button, Select, TranslatedText } from '@/components/ui/standard'
import { Icon } from '@/components/workspace/Icon'
import { loadAuthMode, type AuthMode } from '@/modules/identity/server'

import { DatabaseTestLoginForm } from './DatabaseTestLoginForm'
import { InternalEmailLoginForm } from './InternalEmailLoginForm'
import { ForgetResetToken } from './reset/ForgetResetToken'

export const dynamic = 'force-dynamic'

type LoginPageProps = {
  searchParams: Promise<{ error?: string | string[] | undefined; reset?: string | string[] | undefined }>
}

type LoginPresentation = {
  eyebrow: string
  description: string
  desktopFooter: string
  securityNotice: string
}

const FALLBACK_LOGIN_ERROR = 'loginUi.error.fallback'

const LOGIN_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  access_denied: 'loginUi.error.incomplete',
  access_disabled: 'loginUi.error.disabled',
  authentication_failed: 'loginUi.error.failed',
  configuration: 'loginUi.error.configuration',
  invalid_local_role: 'loginUi.error.role',
  email_not_verified: 'loginUi.error.unverified',
  invalid_callback: 'loginUi.error.expired',
  logout_pending: 'loginUi.error.logout',
  not_invited: 'loginUi.error.notInvited',
  session_limit: 'loginUi.error.sessions',
  service_unavailable: 'loginUi.error.unavailable',
}

const DATABASE_TEST_ERROR_CODES = new Set([
  'authentication_failed',
  'configuration',
  'service_unavailable',
])

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const query = await searchParams
  const errorCode = typeof query.error === 'string' ? query.error : undefined
  let authMode: AuthMode | null = null

  try {
    authMode = loadAuthMode()
  } catch {
    // A rejected environment combination must not expose a usable login entry.
  }

  const presentation = getLoginPresentation(authMode)
  const visibleError = getLoginError(authMode, errorCode)

  return (
    <div className="ui-login">
      <section className="ui-login-brand">
        <div className="ui-brand"><TranslatedText translationKey="ui.brand" /></div>
        <div><h1><TranslatedText translationKey="loginUi.tagline1" /><br /><TranslatedText translationKey="loginUi.tagline2" /></h1><p><TranslatedText translationKey="loginUi.taglineDetail" /></p></div>
        <p><TranslatedText translationKey={presentation.desktopFooter} /></p>
      </section>
      <section className="ui-login-main">
        <Card><div><h2><TranslatedText translationKey="loginUi.title" /></h2><p className="ui-muted"><TranslatedText translationKey={presentation.description} /></p></div>
          {visibleError && <div className="ui-notice warning" role="alert"><TranslatedText translationKey={visibleError} /></div>}
          {!visibleError && query.reset === '1' && <div className="ui-notice" role="status"><TranslatedText translationKey="loginUi.resetDone" /></div>}
          {query.reset === '1' && <ForgetResetToken />}
          <LoginEntry authMode={authMode} />
          <p className="ui-muted"><TranslatedText translationKey={presentation.securityNotice} /></p>
        </Card>
      </section>
    </div>
  )
}

function LoginEntry({ authMode }: { authMode: AuthMode | null }) {
  if (authMode === 'local-synthetic') {
    return (
      <form action="/api/v1/auth/login" method="post" className="space-y-4">
        <Select label={<TranslatedText translationKey="loginUi.role" />} id="role" name="role" defaultValue="founder">
          <option value="founder">Founder</option>
          <option value="admin">Admin</option>
          <option value="advisor">Advisor</option>
          <option value="contractor">Contractor</option>
          <option value="l1">L1</option>
          <option value="l2_international">L2 · International</option>
          <option value="l2_local">L2 · Local</option>
          <option value="l3">L3</option>
        </Select>
        <Button variant="primary" type="submit">
          <Icon name="log-in" size={16} />
          <TranslatedText translationKey="loginUi.signInAsRole" />
        </Button>
      </form>
    )
  }

  if (authMode === 'database-test') return <DatabaseTestLoginForm />

  if (authMode === 'internal-email') {
    return (
      <>
        <InternalEmailLoginForm />
        <a href="/login/forgot" className="ui-link"><TranslatedText translationKey="loginUi.forgotLink" /></a>
      </>
    )
  }

  if (authMode === 'cognito') {
    return (
      <>
        <a href="/api/v1/auth/login" className="ui-button ui-primary ui-full">
          <Icon name="log-in" size={16} />
          <TranslatedText translationKey="loginUi.signInCompany" />
        </a>
        <a
          href="/login/activate"
          className="mt-3 block text-center text-sm"
          style={{ color: 'var(--text-secondary)' }}
        >
          <TranslatedText translationKey="loginUi.activateLink" />
        </a>
      </>
    )
  }

  return null
}

function getLoginPresentation(authMode: AuthMode | null): LoginPresentation {
  if (authMode === 'local-synthetic') {
    return {
      eyebrow: 'loginUi.eyebrow',
      description: 'loginUi.mode.synthetic',
      desktopFooter: 'loginUi.footer',
      securityNotice: 'loginUi.notice.company',
    }
  }

  if (authMode === 'database-test') {
    return {
      eyebrow: 'loginUi.eyebrow',
      description: 'loginUi.mode.database',
      desktopFooter: 'loginUi.footer',
      securityNotice: 'loginUi.notice.company',
    }
  }

  if (authMode === 'internal-email') {
    return {
      eyebrow: 'loginUi.eyebrow',
      description: 'loginUi.mode.email',
      desktopFooter: 'loginUi.footer',
      securityNotice: 'loginUi.notice.invited',
    }
  }

  if (authMode === 'cognito') {
    return {
      eyebrow: 'loginUi.eyebrow',
      description: 'loginUi.mode.cognito',
      desktopFooter: 'loginUi.footerCompany',
      securityNotice: 'loginUi.notice.cognito',
    }
  }

  return {
    eyebrow: 'loginUi.eyebrow',
    description: 'loginUi.mode.unavailable',
    desktopFooter: 'loginUi.footerService',
    securityNotice: 'loginUi.notice.none',
  }
}

function getLoginError(authMode: AuthMode | null, errorCode: string | undefined): string | undefined {
  if (authMode === null) return LOGIN_ERROR_MESSAGES.configuration
  if (!errorCode) return undefined
  if ((authMode === 'database-test' || authMode === 'internal-email') && !DATABASE_TEST_ERROR_CODES.has(errorCode)) {
    return FALLBACK_LOGIN_ERROR
  }
  return LOGIN_ERROR_MESSAGES[errorCode] ?? FALLBACK_LOGIN_ERROR
}

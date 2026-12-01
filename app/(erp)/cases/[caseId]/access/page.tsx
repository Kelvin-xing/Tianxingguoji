'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { Page, PageHeader, Card, Button, Select, Notice, Tag, DataList, SystemData } from '@/components/ui/standard'
import { useParams } from 'next/navigation'
import { getGuardianConfirmationOptions, type GuardianConfirmationOption } from '@/components/cases/candidate-list-client'

type ViewState = 'loading' | 'empty' | 'denied' | 'expired' | 'unavailable' | 'ready'
interface Grant { grant_id: string; portal_viewer_id: string; fingerprint: string; expires_at: string; status: string; record_version: number }

export default function CasePortalAccessPage() {
  const { t, i18n } = useTranslation()
  const { caseId } = useParams<{ caseId: string }>()
  const [state, setState] = useState<ViewState>('loading')
  const [grants, setGrants] = useState<Grant[]>([])
  const [guardians, setGuardians] = useState<readonly GuardianConfirmationOption[]>([])
  const [rawSecretOnce, setRawSecretOnce] = useState<string | null>(null)
  const [commandError, setCommandError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setState('loading')
    try {
      const [response, guardianOptions] = await Promise.all([
        fetch(`/api/v1/cases/${caseId}/portal-grants`, { cache: 'no-store', credentials: 'same-origin' }),
        getGuardianConfirmationOptions(caseId),
      ])
      if (response.status === 401 || response.status === 403) return setState('denied')
      if (response.status === 503) return setState('unavailable')
      if (!response.ok) return setState('unavailable')
      const body = await response.json() as { grants: Grant[] }
      setGrants(body.grants)
      setGuardians(guardianOptions)
      setState(body.grants.length === 0 ? 'empty' : 'ready')
    } catch { setState('unavailable') }
  }, [caseId])
  useEffect(() => { void load() }, [load])

  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCommandError(null)
    const form = new FormData(event.currentTarget)
    const guardianRelationshipId = String(form.get('guardian_relationship_id') ?? '')
    const viewerResponse = await fetch(`/api/v1/cases/${caseId}/portal-viewers`, {
      method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ guardian_relationship_id: guardianRelationshipId }),
    })
    if (viewerResponse.status === 503) return setState('unavailable')
    if (viewerResponse.status === 401 || viewerResponse.status === 403) return setState('denied')
    if (!viewerResponse.ok) return setCommandError(t('portalAccessUi.viewerError'))
    const viewer = await viewerResponse.json() as { portal_viewer_id: string }
    const response = await fetch(`/api/v1/cases/${caseId}/portal-grants`, {
      method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ portal_viewer_id: viewer.portal_viewer_id }),
    })
    if (response.status === 503) return setState('unavailable')
    if (response.status === 401 || response.status === 403) return setState('denied')
    if (!response.ok) return setCommandError(t('portalAccessUi.grantError'))
    const created = await response.json() as { raw_secret_once: string }
    setRawSecretOnce(created.raw_secret_once)
    await load()
  }

  async function revoke(grant: Grant) {
    const response = await fetch(`/api/v1/cases/${caseId}/portal-grants/${grant.grant_id}`, {
      method: 'DELETE', cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ expected_version: grant.record_version, reason_code: 'manual_revoke' }),
    })
    if (response.ok) await load()
  }

  async function rotate(grant: Grant) {
    const response = await fetch(`/api/v1/cases/${caseId}/portal-grants/${grant.grant_id}/rotate`, {
      method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ expected_version: grant.record_version }),
    })
    if (!response.ok) return
    const created = await response.json() as { raw_secret_once: string }
    setRawSecretOnce(created.raw_secret_once)
    await load()
  }

  const canManage = state === 'empty' || state === 'ready'
  const statusLabel = (status: string) => t(`portalAccessUi.${status === 'expired' ? 'expiredStatus' : ['active', 'revoked'].includes(status) ? status : 'pending'}`)
  return <Page>
    <Link className="ui-link" href={`/cases/${caseId}`}>{t('portalAccessUi.back')}</Link>
    <PageHeader title={t('portalAccessUi.title')} description={t('portalAccessUi.description')} />
    {canManage && rawSecretOnce && <Card title={t('portalAccessUi.secretTitle')} role="status">
      <code className="ui-secret" data-testid="portal-secret">{rawSecretOnce}</code>
      <div className="ui-actions"><Button onClick={() => setRawSecretOnce(null)}>{t('portalAccessUi.clear')}</Button></div>
    </Card>}
    {canManage && <Card><form onSubmit={issue} className="ui-stack">
      <Select label={t('portalAccessUi.guardian')} name="guardian_relationship_id" required defaultValue="">
        <option value="" disabled>{t('portalAccessUi.choose')}</option>
        {guardians.map(guardian => <option value={guardian.guardian_relationship_id} key={guardian.guardian_relationship_id}>
          {guardian.display_name} · {guardian.relationship_description?.trim() || guardian.relationship_type}{guardian.is_primary_contact ? ` · ${t('portalAccessUi.primary')}` : ''}
        </option>)}
      </Select>
      <p className="ui-muted">{t('portalAccessUi.expiry')}</p>
      {commandError && <Notice warning>{commandError}</Notice>}
      <div className="ui-actions"><Button variant="primary" type="submit" disabled={guardians.length === 0}>{t('portalAccessUi.issue')}</Button></div>
    </form></Card>}
    {state !== 'ready' && <Notice warning={state === 'denied' || state === 'unavailable'}>{t(`portalAccessUi.${state}`)}</Notice>}
    {state === 'ready' && <Card title={t('portalAccessUi.existing')}>
      {grants.map(grant => <article key={grant.grant_id} className="ui-inset ui-stack">
        <Tag tone={grant.status === 'active' ? 'primary' : 'neutral'}>{statusLabel(grant.status)}</Tag>
        <DataList items={[{ label: t('portalAccessUi.expires'), value: new Date(grant.expires_at).toLocaleString(i18n.language === 'en' ? 'en-GB' : 'zh-HK') }]} />
        <div className="ui-actions">
          <Button variant="secondary" disabled={grant.status !== 'active'} onClick={() => rotate(grant)}>{t('portalAccessUi.rotate')}</Button>
          <Button disabled={grant.status !== 'active'} onClick={() => revoke(grant)}>{t('portalAccessUi.revoke')}</Button>
        </div>
      </article>)}
    </Card>}
    {canManage && grants.length > 0 && <SystemData>{grants.map(grant => <DataList key={grant.grant_id} items={[
      { label: t('portalAccessUi.fingerprint'), value: grant.fingerprint },
      { label: t('portalAccessUi.version'), value: grant.record_version },
    ]} />)}</SystemData>}
  </Page>
}

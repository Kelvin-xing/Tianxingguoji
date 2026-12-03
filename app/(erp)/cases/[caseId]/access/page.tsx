'use client'

import { FormEvent, useEffect, useMemo, useSyncExternalStore } from 'react'
import { PortalAccessController } from '@/components/portal/access-controller'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { Page, PageHeader, Card, Button, ConfirmButton, Select, Notice, Tag, DataList, SystemData } from '@/components/ui/standard'
import { useParams } from 'next/navigation'
import { getGuardianConfirmationOptions, type GuardianConfirmationOption } from '@/components/cases/candidate-list-client'
import { formatHkDateTime } from "@/components/ui/format-date";

export default function CasePortalAccessPage() {
  const { t } = useTranslation()
  const { caseId } = useParams<{ caseId: string }>()
  const controller = useMemo(() => new PortalAccessController<GuardianConfirmationOption>(
    caseId, (...args) => fetch(...args), () => getGuardianConfirmationOptions(caseId), () => crypto.randomUUID(),
  ), [caseId])
  const { state, grants, guardians, secret: rawSecretOnce, error: commandError, busy } =
    useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot)
  useEffect(() => { void controller.load() }, [controller])

  function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void controller.issue(String(form.get('guardian_relationship_id') ?? ''))
  }

  const canManage = state === 'empty' || state === 'ready'
  const relationshipLabel = (type?: string | null, description?: string | null) =>
    description?.trim() || (type ? t(`guardianRelationshipType.${type}`, { defaultValue: t('portalAccessUi.relationshipFallback') }) : t('portalAccessUi.relationshipFallback'))
  const statusLabel = (status: string) => t(`portalAccessUi.${status === 'expired' ? 'expiredStatus' : ['active', 'revoked'].includes(status) ? status : 'pending'}`)
  return <Page>
    <Link className="ui-link" href={`/cases/${caseId}`}>{t('portalAccessUi.back')}</Link>
    <PageHeader title={t('portalAccessUi.title')} description={t('portalAccessUi.description')} />
    {state !== 'denied' && rawSecretOnce && <Card title={t('portalAccessUi.secretTitle')} role="status">
      <code className="ui-secret" data-testid="portal-secret">{rawSecretOnce}</code>
      <div className="ui-actions"><Button onClick={() => controller.clearSecret()}>{t('portalAccessUi.clear')}</Button></div>
    </Card>}
    {canManage && <Card><form onSubmit={issue} className="ui-stack">
      <Select label={t('portalAccessUi.guardian')} name="guardian_relationship_id" required defaultValue="">
        <option value="" disabled>{t('portalAccessUi.choose')}</option>
        {guardians.map(guardian => <option value={guardian.guardian_relationship_id} key={guardian.guardian_relationship_id}>
          {guardian.display_name} · {relationshipLabel(guardian.relationship_type, guardian.relationship_description)}{guardian.is_primary_contact ? ` · ${t('portalAccessUi.primary')}` : ''}
        </option>)}
      </Select>
      <p className="ui-muted">{t('portalAccessUi.expiry')}</p>

      <div className="ui-actions"><Button variant="primary" type="submit" disabled={busy || guardians.length === 0}>{t('portalAccessUi.issue')}</Button></div>
    </form></Card>}
    {commandError && <Notice warning>{t(`portalAccessUi.${commandError}`)}</Notice>}
    {state !== 'ready' && <Notice warning={state === 'denied' || state === 'unavailable'}>{t(`portalAccessUi.${state}`)}</Notice>}
    {state === 'ready' && <Card title={t('portalAccessUi.existing')}>
      {grants.map(grant => <article key={grant.grant_id} className="ui-inset ui-stack" data-testid="portal-grant">
        <div className="ui-row">
          {grant.display_name
            ? <span><strong>{grant.display_name}</strong> <span className="ui-muted">· {relationshipLabel(grant.relationship_type, grant.relationship_description)}</span></span>
            : <span className="ui-muted">{t('portalAccessUi.guardianUnavailable')}</span>}
          <Tag tone={grant.status === 'active' ? 'primary' : 'neutral'}>{statusLabel(grant.status)}</Tag>
        </div>
        <DataList items={[{ label: t('portalAccessUi.expires'), value: formatHkDateTime(grant.expires_at) }]} />
        <div className="ui-actions">
          <ConfirmButton variant="secondary" disabled={busy || grant.status !== 'active'} confirmation={t('portalAccessUi.rotateConfirm')} confirmationDetail={<p>{grant.display_name ? `${grant.display_name} · ` : ''}{t('portalAccessUi.rotateConfirmDetail')}</p>} onClick={() => controller.rotate(grant)}>{t('portalAccessUi.rotate')}</ConfirmButton>
          <ConfirmButton disabled={busy || grant.status !== 'active'} confirmation={t('portalAccessUi.revokeConfirm')} confirmationDetail={<p>{grant.display_name ? `${grant.display_name} · ` : ''}{t('portalAccessUi.revokeConfirmDetail')}</p>} onClick={() => controller.revoke(grant)}>{t('portalAccessUi.revoke')}</ConfirmButton>
        </div>
      </article>)}
    </Card>}
    {canManage && grants.length > 0 && <SystemData>{grants.map(grant => <DataList key={grant.grant_id} items={[
      { label: t('portalAccessUi.guardian'), value: grant.display_name ?? t('portalAccessUi.guardianUnavailable') },
      { label: t('portalAccessUi.fingerprint'), value: grant.fingerprint },
      { label: t('portalAccessUi.version'), value: grant.record_version },
    ]} />)}</SystemData>}
  </Page>
}

'use client'

import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useCallback, useEffect, useState } from 'react'

import { Page, PageHeader, Card, Button, Input, FilledData, Empty, Notice, SystemData, DataList, CopyText } from '@/components/ui/standard'
import { useTranslation } from 'react-i18next'
import { ApiClientError, requestApi } from '@/lib/api/client'

type EmploymentType = 'FULL_TIME' | 'PART_TIME'
interface OwnProfile { readonly user_id: string; readonly email: string; readonly display_name: string | null; readonly employment_type: EmploymentType | null; readonly profile_record_version: number | null; readonly updated_at: string }

export default function ProfilePage() {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const [profile, setProfile] = useState<OwnProfile | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [state, setState] = useState<'loading' | 'ready' | 'saving' | 'saved' | 'unavailable' | 'error'>('loading')
  const [message, setMessage] = useState<Copy | null>(null)

  const load = useCallback(() => {
    setState('loading')
    setMessage(null)
    void requestApi({ path: '/api/v1/auth/me/profile' }, decodeOwnProfile)
      .then((value) => { setProfile(value); setDisplayName(value.display_name ?? ''); setState('ready') })
      .catch((error) => setState(error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE' ? 'unavailable' : 'error'))
  }, [])
  useEffect(() => {
    void requestApi({ path: '/api/v1/auth/me/profile' }, decodeOwnProfile)
      .then((value) => { setProfile(value); setDisplayName(value.display_name ?? ''); setState('ready') })
      .catch((error) => setState(error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE' ? 'unavailable' : 'error'))
  }, [])

  async function save() {
    if (!profile || displayName.trim().length < 1) { setMessage(copy("profileUi.nicknameRequired")); return }
    setState('saving')
    setMessage(null)
    try {
      await requestApi({ path: '/api/v1/auth/me/profile', method: 'PATCH', idempotencyKey: `own-profile-${crypto.randomUUID()}`, body: { display_name: displayName.trim(), expected_profile_record_version: profile.profile_record_version } }, decodeReceipt)
      const refreshed = await requestApi({ path: '/api/v1/auth/me/profile' }, decodeOwnProfile)
      setProfile(refreshed)
      setDisplayName(refreshed.display_name ?? '')
      setState('saved')
      setEditing(false)
    } catch (error) {
      setState('ready')
      if (error instanceof ApiClientError && error.code === 'STALE_VERSION') setMessage(copy("profileUi.stale"))
      else if (error instanceof ApiClientError && error.code === 'CONFLICT') setMessage(copy("profileUi.notInitialised"))
      else setMessage(copy("profileUi.saveFailed"))
    }
  }

  return <Page>
    <PageHeader title={i18n.t("profileUi.title")} description={i18n.t("profileUi.description")} />
    <Card title={t('workUi.profile')} editing={editing} action={profile && <Button variant="text" disabled={state === 'saving'} onClick={() => { setDisplayName(profile.display_name ?? ''); setEditing(!editing) }}>{t(editing ? 'ui.cancel' : 'workUi.edit')}</Button>}>
      {state === 'loading' && <Empty title={i18n.t("profileUi.loading")} />}
      {(state === 'unavailable' || state === 'error') && <Empty title={state === 'unavailable' ? i18n.t("profileUi.unavailable") : i18n.t("profileUi.loadFailed")} action={<Button onClick={load}>{i18n.t("profileUi.reload")}</Button>} />}
      {profile && ['ready', 'saving', 'saved'].includes(state) && <>
        <FilledData missingLabel={count => t('caseUi.missing', { count })} items={[
          { label: i18n.t("profileUi.email"), value: profile.email, filled: Boolean(profile.email) },
          { label: i18n.t("profileUi.employment"), value: employmentLabel(profile.employment_type), filled: Boolean(profile.employment_type) },
          ...(!editing ? [{ label: i18n.t("profileUi.nickname"), value: profile.display_name, filled: Boolean(profile.display_name) }] : []),
        ]} />
        {editing && <form className="ui-stack" onSubmit={event => { event.preventDefault(); void save() }}>
          <Input label={i18n.t("profileUi.nickname")} value={displayName} maxLength={100} required disabled={state === 'saving'} onChange={event => { setDisplayName(event.target.value); setMessage(null); if (state === 'saved') setState('ready') }} />
          <div className="ui-actions"><Button type="button" disabled={state === 'saving'} onClick={() => { setDisplayName(profile.display_name ?? ''); setEditing(false) }}>{t('ui.cancel')}</Button><Button variant="primary" type="submit" disabled={state === 'saving' || displayName.trim().length < 1}>{state === 'saving' ? i18n.t("profileUi.saving") : i18n.t("profileUi.save")}</Button></div>
        </form>}
        {message && <Notice warning><CopyText value={message} /></Notice>}
        {state === 'saved' && <Notice>{i18n.t("profileUi.saved")}</Notice>}
      </>}
    </Card>
    {profile && <SystemData><DataList items={[{ label: t('workUi.userId'), value: profile.user_id }, { label: t('workUi.version'), value: profile.profile_record_version }]} /></SystemData>}
  </Page>
}

function employmentLabel(value: EmploymentType | null): string { return value === 'FULL_TIME' ? i18n.t("profileUi.employmentType.FULL_TIME") : value === 'PART_TIME' ? i18n.t("profileUi.employmentType.PART_TIME") : i18n.t("profileUi.employmentType.unset") }
function decodeOwnProfile(value: unknown): OwnProfile { if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Invalid profile.'); const row = value as Record<string, unknown>; if (typeof row.user_id !== 'string' || typeof row.email !== 'string' || (row.display_name !== null && typeof row.display_name !== 'string') || (row.employment_type !== null && row.employment_type !== 'FULL_TIME' && row.employment_type !== 'PART_TIME') || (row.profile_record_version !== null && (!Number.isSafeInteger(row.profile_record_version) || Number(row.profile_record_version) < 1)) || typeof row.updated_at !== 'string') throw new TypeError('Invalid profile.'); return row as unknown as OwnProfile }
function decodeReceipt(value: unknown) { if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Invalid receipt.'); const row = value as Record<string, unknown>; if (typeof row.user_id !== 'string' || typeof row.receipt_id !== 'string' || typeof row.replayed !== 'boolean') throw new TypeError('Invalid receipt.'); return row }

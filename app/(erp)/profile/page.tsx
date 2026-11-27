'use client'

import { useCallback, useEffect, useState } from 'react'

import { Page, PageHeader, Card, Button, Input, FilledData, Empty, Notice, SystemData, DataList } from '@/components/ui/standard'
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
  const [message, setMessage] = useState<string | null>(null)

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
    if (!profile || displayName.trim().length < 1) { setMessage('請輸入暱稱。'); return }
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
      if (error instanceof ApiClientError && error.code === 'STALE_VERSION') setMessage('資料已更新，請重新載入後再修改。')
      else if (error instanceof ApiClientError && error.code === 'CONFLICT') setMessage('員工資料尚未初始化，請由 Founder 或 Admin 先設定員工類型。')
      else setMessage('儲存失敗，請稍後重試。')
    }
  }

  return <Page>
    <PageHeader title="個人資料" description="修改工作台暱稱。登入電郵、員工類型和角色不會改變。" />
    <Card title={t('workUi.profile')} editing={editing} action={profile && <Button variant="text" disabled={state === 'saving'} onClick={() => { setDisplayName(profile.display_name ?? ''); setEditing(!editing) }}>{t(editing ? 'ui.cancel' : 'workUi.edit')}</Button>}>
      {state === 'loading' && <Empty title="正在載入個人資料" />}
      {(state === 'unavailable' || state === 'error') && <Empty title={state === 'unavailable' ? '個人資料暫時不可用' : '個人資料讀取失敗'} action={<Button onClick={load}>重新載入</Button>} />}
      {profile && ['ready', 'saving', 'saved'].includes(state) && <>
        <FilledData missingLabel={count => t('caseUi.missing', { count })} items={[
          { label: '登入電郵', value: profile.email, filled: Boolean(profile.email) },
          { label: '員工類型', value: employmentLabel(profile.employment_type), filled: Boolean(profile.employment_type) },
          ...(!editing ? [{ label: '暱稱', value: profile.display_name, filled: Boolean(profile.display_name) }] : []),
        ]} />
        {editing && <form className="ui-stack" onSubmit={event => { event.preventDefault(); void save() }}>
          <Input label="暱稱" value={displayName} maxLength={100} required disabled={state === 'saving'} onChange={event => { setDisplayName(event.target.value); setMessage(null); if (state === 'saved') setState('ready') }} />
          <div className="ui-actions"><Button type="button" disabled={state === 'saving'} onClick={() => { setDisplayName(profile.display_name ?? ''); setEditing(false) }}>{t('ui.cancel')}</Button><Button variant="primary" type="submit" disabled={state === 'saving' || displayName.trim().length < 1}>{state === 'saving' ? '儲存中' : '儲存暱稱'}</Button></div>
        </form>}
        {message && <Notice warning>{message}</Notice>}
        {state === 'saved' && <Notice>暱稱已儲存。</Notice>}
      </>}
    </Card>
    {profile && <SystemData><DataList items={[{ label: t('workUi.userId'), value: profile.user_id }, { label: t('workUi.version'), value: profile.profile_record_version }]} /></SystemData>}
  </Page>
}

function employmentLabel(value: EmploymentType | null): string { return value === 'FULL_TIME' ? '正式員工' : value === 'PART_TIME' ? '兼職' : '尚未設定' }
function decodeOwnProfile(value: unknown): OwnProfile { if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Invalid profile.'); const row = value as Record<string, unknown>; if (typeof row.user_id !== 'string' || typeof row.email !== 'string' || (row.display_name !== null && typeof row.display_name !== 'string') || (row.employment_type !== null && row.employment_type !== 'FULL_TIME' && row.employment_type !== 'PART_TIME') || (row.profile_record_version !== null && (!Number.isSafeInteger(row.profile_record_version) || Number(row.profile_record_version) < 1)) || typeof row.updated_at !== 'string') throw new TypeError('Invalid profile.'); return row as unknown as OwnProfile }
function decodeReceipt(value: unknown) { if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Invalid receipt.'); const row = value as Record<string, unknown>; if (typeof row.user_id !== 'string' || typeof row.receipt_id !== 'string' || typeof row.replayed !== 'boolean') throw new TypeError('Invalid receipt.'); return row }

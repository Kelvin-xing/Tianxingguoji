'use client'

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'

import { Page, PageHeader, Card, Search, Select, Table, Tag, Empty, Button, SystemData, TranslatedText } from '@/components/ui/standard'
import { Icon } from '@/components/workspace/Icon'
import { decodeWorkspaceAuth } from '@/components/layout/workspace-navigation'
import { ApiClientError, requestApi } from '@/lib/api/client'
import { listStudents, type StudentListItemDto } from '@/components/crm/f2-contract'

type LoadState = 'loading' | 'ready' | 'empty' | 'error' | 'unavailable' | 'denied'

export default function StudentsPage() {
  useTranslation();
  const [canCreate, setCanCreate] = useState(false)
  const [canReviewDeletion, setCanReviewDeletion] = useState(false)
  const [canReadReferralSources, setCanReadReferralSources] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    requestApi({path:'/api/v1/auth/me',signal:controller.signal},decodeWorkspaceAuth)
      .then(auth=> {
        if(controller.signal.aborted) return
        const has=(capability:string)=>auth.capabilities.some(item=>String(item)===capability)
        setCanCreate(has('students.create'))
        setCanReviewDeletion(has('students.deletion.review'))
        setCanReadReferralSources(has('referral_sources.read'))
      })
      .catch(()=> {if(!controller.signal.aborted){setCanCreate(false);setCanReviewDeletion(false);setCanReadReferralSources(false)}})
    return ()=>controller.abort()
  },[])
  const [students, setStudents] = useState<readonly StudentListItemDto[]>([])
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'active' | 'pending_delete' | ''>('active')
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [requestId, setRequestId] = useState<string | null>(null)

  const [reloadToken, setReloadToken] = useState(0)
  const load = useCallback(() => setReloadToken((value) => value + 1), [])

  // Typing waits briefly before searching, and a newer search cancels the
  // older request so a slow early answer cannot overwrite the latest list.
  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setLoadState('loading')
      setRequestId(null)
      listStudents({ q: search, status: status || undefined }, controller.signal)
        .then((items) => {
          setStudents(items)
          setLoadState(items.length === 0 ? 'empty' : 'ready')
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          setRequestId(error instanceof ApiClientError ? error.requestId : null)
          if (error instanceof ApiClientError && error.code === 'FORBIDDEN') setLoadState('denied')
          else if (error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE') setLoadState('unavailable')
          else setLoadState('error')
        })
    }, search.trim() ? 300 : 0)
    return () => { clearTimeout(timer); controller.abort() }
  }, [search, status, reloadToken])
  const filtering = search.trim() !== '' || status === 'pending_delete'

  return <Page>
    <PageHeader title={i18n.t("studentUi.list.title")} description={i18n.t("studentUi.list.description")} action={canCreate || canReviewDeletion || canReadReferralSources ? <div className="ui-actions">{canReadReferralSources ? <Link href="/referral-sources" className="ui-button ui-secondary"><Icon name="briefcase" size={16} />{i18n.t("referralUi.title")}</Link> : null}{canReviewDeletion ? <Link href="/students/deletion-requests" className="ui-button ui-secondary"><Icon name="shield" size={16} />{i18n.t("studentUi.list.deletionReview")}</Link> : null}{canCreate ? <Link href="/students/new" className="ui-button ui-primary"><Icon name="plus" size={16} />{i18n.t("studentUi.create")}</Link> : null}</div> : undefined} />
    <Card>
      <div className="ui-filters">
        <Search label={i18n.t("studentUi.list.search")} placeholder={i18n.t("studentUi.list.searchPlaceholder")} value={search} onChange={event => setSearch(event.target.value)} />
        <Select label={i18n.t("studentUi.list.statusFilter")} value={status} onChange={event => setStatus(event.target.value as typeof status)}><option value="active">{i18n.t("studentUi.status.active")}</option><option value="pending_delete">{i18n.t("studentUi.status.pending_delete")}</option><option value="">{i18n.t("studentUi.list.all")}</option></Select>
      </div>
      {loadState === 'loading' && <Empty title={i18n.t("studentUi.list.loading")} detail={i18n.t("studentUi.wait")} />}
      {loadState === 'empty' && (filtering
        ? <Empty title={i18n.t("studentUi.list.empty")} detail={i18n.t("studentUi.list.emptyDetail")} action={<Button onClick={() => { setSearch(''); setStatus('active') }}>{i18n.t("ui.clearFilters")}</Button>} />
        : <Empty title={i18n.t("studentUi.list.none")} detail={canCreate ? i18n.t("studentUi.list.noneDetail") : i18n.t("studentUi.list.noneReadOnly")} action={canCreate ? <Link href="/students/new" className="ui-button ui-primary"><Icon name="plus" size={16} />{i18n.t("studentUi.create")}</Link> : undefined} />)}
      {loadState === 'denied' && <Empty title={i18n.t("studentUi.list.denied")} detail={i18n.t("studentUi.list.deniedDetail")} />}
      {(loadState === 'unavailable' || loadState === 'error') && <Empty title={loadState === 'unavailable' ? i18n.t("studentUi.list.unavailable") : i18n.t("studentUi.list.loadFailed")} detail={i18n.t("studentUi.list.retryDetail")} action={<Button onClick={load}>{i18n.t("studentUi.reload")}</Button>} />}
      {loadState === 'ready' && <Table headings={[i18n.t("studentUi.student"), i18n.t("studentUi.list.status"), i18n.t("studentUi.list.updatedAt"), '']}>
        {students.map(student => <tr key={student.id}>
          <td><Link href={`/students/${student.id}`}><strong>{student.display_name}</strong></Link>{student.contact_hint && <div className="ui-muted">{student.contact_hint}</div>}</td>
          <td><Tag tone={student.status === 'active' ? 'primary' : 'warning'}>{student.status === 'active' ? i18n.t("studentUi.status.active") : i18n.t("studentUi.status.pending_delete")}</Tag></td>
          <td>{formatDate(student.updated_at)}</td>
          <td><Link href={`/students/${student.id}`} className="ui-button ui-text" aria-label={i18n.t("studentUi.list.view")}><Icon name="chevron-right" size={16} /></Link></td>
        </tr>)}
      </Table>}
      {(loadState === 'ready' || loadState === 'empty') && <p className="ui-muted" aria-live="polite"><TranslatedText translationKey="studentUi.countPrefix" /> {students.length} <TranslatedText translationKey="studentUi.countSuffix" /></p>}
    </Card>
    {requestId && <SystemData>{requestId}</SystemData>}
  </Page>
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'zh-HK')
}

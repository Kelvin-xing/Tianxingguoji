'use client'

import i18n from "i18next";
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'
import { Page, PageHeader, Card, Input, Select, Table, Tag, Notice, Empty, Button } from '@/components/ui/standard'
import type { CaseStage } from '@/types'
import { listCases } from '@/components/crm/f2-contract'

interface CaseListItem {
  id: string
  caseNumber: string
  studentId: string
  studentName: string
  intakeYear: number
  admissionType: string
  stage: CaseStage
  updatedAt: string
}

const caseStageLabels = (): Record<CaseStage, string> => ({
  signed: i18n.t("caseUi.stage.signed"),
  background_collection: i18n.t("caseUi.stage.background_collection"),
  school_selection_confirmed: i18n.t("caseUi.stage.school_selection_confirmed"),
  application_in_progress: i18n.t("caseUi.stage.application_in_progress"),
  interview_preparation: i18n.t("caseUi.stage.interview_preparation"),
  application_submitted: i18n.t("caseUi.stage.application_submitted"),
  awaiting_result: i18n.t("caseUi.stage.awaiting_result"),
  offer_confirmed: i18n.t("caseUi.stage.offer_confirmed"),
  closed: i18n.t("caseUi.stage.closed"),
})

type CaseStatusFilter = 'all' | 'active' | 'closed'

const caseStatusLabels = (): Record<CaseStatusFilter, string> => ({
  all: i18n.t("caseUi.list.allStatuses"),
  active: i18n.t("caseUi.status.active"),
  closed: i18n.t("caseUi.stage.closed"),
})

export default function CasesPage() {
  useTranslation();
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<CaseStatusFilter>('all')
  const [stage, setStage] = useState<CaseStage | 'all'>('all')
  const [caseRecords, setCaseRecords] = useState<CaseListItem[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')

  function loadCases() {
    setLoadState('loading')
    listCases()
      .then((items) => {
        setCaseRecords(items.map((item) => ({
          id: item.id,
          caseNumber: item.case_number,
          studentId: item.student_id,
          studentName: item.student_name,
          intakeYear: item.intake_year,
          admissionType: item.admission_type,
          stage: item.stage as CaseStage,
          updatedAt: item.updated_at,
        })))
        setLoadState('ready')
      })
      .catch(() => setLoadState('error'))
  }

  useEffect(() => {
    queueMicrotask(loadCases)
  }, [])

  const filtered = useMemo(() => caseRecords.filter((item) => {
    const query = search.trim().toLowerCase()
    const matchesSearch = !query || `${item.caseNumber} ${item.studentName} ${item.studentId}`.toLowerCase().includes(query)
    const matchesStatus = status === 'all' || (status === 'closed' ? item.stage === 'closed' : item.stage !== 'closed')
    return matchesSearch && matchesStatus && (stage === 'all' || item.stage === stage)
  }), [caseRecords, search, stage, status])

  return <Page>
    <PageHeader title={i18n.t("caseUi.list.title")} description={i18n.t("caseUi.list.description")}
      action={<Link href="/cases/new" className="ui-button ui-primary">{i18n.t("caseUi.list.create")}</Link>} />
    <Card title={i18n.t("caseUi.list.card")}>
      <p className="ui-muted">{loadState === 'ready' ? <>{i18n.t('caseUi.list.count', { count: caseRecords.length })}</> : i18n.t("caseUi.list.filterHint")}</p>
      <div className="ui-filters">
        <Input type="search" label={i18n.t("caseUi.list.search")} placeholder={i18n.t("caseUi.list.searchPlaceholder")} value={search} onChange={event => setSearch(event.target.value)} />
        <Select label={i18n.t("caseUi.list.statusFilter")} value={status} onChange={event => setStatus(event.target.value as CaseStatusFilter)}>
          {Object.entries(caseStatusLabels()).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
        <Select label={i18n.t("caseUi.list.stageFilter")} value={stage} onChange={event => setStage(event.target.value as CaseStage | 'all')}>
          <option value="all">{i18n.t("caseUi.list.allStages")}</option>
          {Object.entries(caseStageLabels()).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
      </div>
      {loadState === 'loading' && <Notice>{i18n.t("caseUi.list.loading")}</Notice>}
      {loadState === 'error' && <Notice warning>{i18n.t("caseUi.list.unavailable")}<Button onClick={loadCases}>{i18n.t("caseUi.list.reload")}</Button></Notice>}
      {loadState === 'ready' && <>
        {filtered.length ? <Table headings={[i18n.t("caseUi.list.studentColumn"), i18n.t("caseUi.list.title"), i18n.t("caseUi.list.stageColumn"), i18n.t("caseUi.list.updatedColumn")]}>
          {filtered.map(item => <CaseRow key={item.id} item={item} />)}
        </Table> : caseRecords.length === 0
          ? <Empty title={i18n.t("caseUi.list.none")} detail={i18n.t("caseUi.list.noneDetail")} action={<Link href="/cases/new" className="ui-button ui-primary">{i18n.t("caseUi.list.create")}</Link>} />
          : <Empty title={i18n.t("caseUi.list.empty")} detail={i18n.t("caseUi.list.emptyDetail")} action={<Button onClick={() => { setSearch(''); setStatus('all'); setStage('all') }}>{i18n.t("ui.clearFilters")}</Button>} />}
        <footer className="ui-pagination">{i18n.t('caseUi.list.showing', { shown: filtered.length, total: caseRecords.length })}</footer>
      </>}
    </Card>
  </Page>
}

function CaseRow({ item }: { item: CaseListItem }) {
  const { t } = useTranslation()
  return <tr>
    <td><div className="ui-name-links"><Link href={`/cases/${item.id}`} className="ui-link"><strong>{item.studentName || i18n.t("caseUi.list.unnamed")}</strong></Link>
      <Link href={`/students/${item.studentId}`} className="ui-subtle-link">{t('caseUi.viewStudent')}</Link></div>
      <p className="ui-muted">{item.intakeYear} · {item.admissionType === 'entry' ? i18n.t("caseUi.admission.entry") : item.admissionType === 's1_admission' ? i18n.t("caseUi.admission.s1_admission") : item.admissionType === 'transfer' ? i18n.t("caseUi.admission.transfer") : item.admissionType}</p>
    </td>
    <td><Link href={`/cases/${item.id}`} className="ui-link">{item.caseNumber}</Link></td>
    <td><Tag tone={item.stage === 'closed' ? 'neutral' : 'primary'}>{caseStageLabels()[item.stage]}</Tag></td>
    <td>{formatDate(item.updatedAt)}</td>
  </tr>
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'zh-HK')
}

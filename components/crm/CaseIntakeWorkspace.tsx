'use client'

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'

import { createK12Case, listIntakeOptions, type IntakeOptionsDto } from '@/components/crm/f2-contract'
import { DeniedState, ErrorState, LoadingState, StaleState, SuccessState, UnavailableState } from '@/components/states/WorkspaceState'
import { ApiClientError } from '@/lib/api/client'
import { Button, Card, FieldInput, FieldSelect, Notice } from '@/components/ui/standard'
import { formatHkDateTime } from "@/components/ui/format-date";

export function CaseIntakeWorkspace() {
  useTranslation();
  const [businessCategory, setBusinessCategory] = useState<'' | 'international_school' | 'local_school'>('')
  const [availableCategories, setAvailableCategories] = useState<readonly ('international_school' | 'local_school')[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'denied' | 'unavailable' | 'error' | 'stale' | 'success'>('ready')
  useEffect(() => {
    let current = true
    const categories = ['international_school', 'local_school'] as const
    void Promise.all(categories.map(async (category) => {
      try {
        await listIntakeOptions({ business_category: category })
        return category
      } catch (error: unknown) {
        // The existing intake endpoint remains the authority for each category.
        if (error instanceof ApiClientError && error.code === 'FORBIDDEN') return null
        throw error
      }
    })).then((values) => {
      if (current) setAvailableCategories(values.filter((value) => value !== null))
    }).catch(() => { if (current) setState('unavailable') })
    return () => { current = false }
  }, [])
  const inFlight = useRef(false)
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null)
  const [options, setOptions] = useState<IntakeOptionsDto | null>(null)
  const [studentId, setStudentId] = useState('')
  const [advisorId, setAdvisorId] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [intakeYear, setIntakeYear] = useState(String(new Date().getFullYear() + 1))
  const [admissionType, setAdmissionType] = useState<'entry' | 'transfer'>('entry')
  const [signedAt, setSignedAt] = useState('')
  const signedAtInput = useRef<HTMLInputElement>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [problems, setProblems] = useState<readonly string[]>([])
  const [receipt, setReceipt] = useState<{ readonly case_id: string; readonly assessment_url: string } | null>(null)

  useEffect(() => {
    if (!businessCategory) return
    let current = true
    void listIntakeOptions({ business_category: businessCategory }).then((value) => {
      if (!current) return
      const preselected = new URLSearchParams(window.location.search).get('studentId') ?? new URLSearchParams(window.location.search).get('student')
      setOptions(value)
      setStudentId(value.students.some((item) => item.id === preselected) ? preselected! : '')
      setAdvisorId('')
      setState('ready')
    }).catch((error: unknown) => {
      if (!current) return
      const code = error instanceof ApiClientError ? error.code : 'UNAVAILABLE'
      setErrorCode(code)
      setState(code === 'FORBIDDEN' ? 'denied' : 'unavailable')
    })
    return () => { current = false }
  }, [businessCategory])

  function changeCategory(value: typeof businessCategory) {
    setBusinessCategory(value)
    setOptions(null)
    setStudentId('')
    setAdvisorId('')
    setSourceId('')
    setErrorCode(null)
    setState(value ? 'loading' : 'ready')
    attempt.current = null
  }

  const selectedStudent = useMemo(() => options?.students.find((item) => item.id === studentId), [options, studentId])
  const selectedAdvisor = useMemo(() => options?.advisors.find((item) => item.id === advisorId), [options, advisorId])
  const selectedSource = useMemo(() => options?.referral_sources.find((item) => item.id === sourceId), [options, sourceId])

  async function submit() {
    if (inFlight.current) return
    setErrorCode(null)
    const submittedSignedAt = signedAtInput.current?.value || signedAt
    const found = intakeProblems({ businessCategory, student: Boolean(selectedStudent), advisor: Boolean(selectedAdvisor), intakeYear, signedAt: submittedSignedAt })
    setProblems(found)
    if (found.length > 0) return
    inFlight.current = true
    setState('loading')
    try {
      const body = { business_category: businessCategory, student_id: studentId, primary_advisor_role_binding_id: advisorId, referral_source_id: sourceId || null, intake_year: Number(intakeYear), admission_type: admissionType, signed_at: new Date(`${submittedSignedAt}+08:00`).toISOString() }
      const fingerprint = JSON.stringify(body)
      if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() }
      const result = await createK12Case(body, attempt.current.key)
      setReceipt({ case_id: result.case_id, assessment_url: result.assessment_url }); setState('success')
    } catch (error: unknown) {
      setErrorCode(error instanceof ApiClientError ? error.code : 'CREATE_FAILED')
      if (error instanceof ApiClientError && error.code === 'VALIDATION_FAILED') {
        // Stay on the form and name the fields the server rejected.
        const fields = Object.keys(error.fieldErrors).map(field => FIELD_LABELS[field]).filter((key): key is string => Boolean(key)).map(key => i18n.t(key))
        setProblems(fields.length > 0 ? fields.map(label => i18n.t("caseIntakeUi.problem.serverField", { field: label })) : [i18n.t("caseIntakeUi.incompleteDetail")])
        setState('ready')
      } else if (error instanceof ApiClientError && error.code === 'FORBIDDEN') setState('denied')
      else if (error instanceof ApiClientError && error.code === 'STALE_VERSION') setState('stale')
      else setState(error instanceof ApiClientError && error.code === 'SERVICE_UNAVAILABLE' ? 'unavailable' : 'error')
    } finally { inFlight.current = false }
  }

  if (state === 'loading' && !options) return <LoadingState title={i18n.t("caseIntakeUi.loading")} detail={i18n.t("caseIntakeUi.wait")} />
  if (state === 'denied') return <DeniedState title={i18n.t("caseIntakeUi.denied")} detail={i18n.t("caseIntakeUi.deniedDetail")} onRetry={() => window.location.reload()} />
  if (state === 'unavailable') return <UnavailableState title={i18n.t("caseIntakeUi.unavailable")} detail={i18n.t("caseIntakeUi.retryLater")} onRetry={() => window.location.reload()} />
  if (state === 'stale') return <StaleState title={i18n.t("caseIntakeUi.stale")} detail={i18n.t("caseIntakeUi.staleDetail")} onRetry={() => window.location.reload()} />
  if (state === 'success' && receipt) return <SuccessState title={i18n.t("caseIntakeUi.created")} detail={i18n.t("caseIntakeUi.createdDetail")} action={<div className="ui-actions"><Link className="ui-button ui-primary" href={receipt.assessment_url}>{i18n.t("caseIntakeUi.openAssessment")}</Link><Link className="ui-button ui-secondary" href="/cases">{i18n.t("caseIntakeUi.backToCases")}</Link></div>} />
  if (state === 'error') return <ErrorState title={i18n.t("caseIntakeUi.incomplete")} detail={errorCode === 'VALIDATION_FAILED' ? i18n.t("caseIntakeUi.incompleteDetail") : errorCode === 'CONFLICT' ? i18n.t("caseIntakeUi.duplicate") : i18n.t("caseIntakeUi.checkAndRetry")} onRetry={() => setState('ready')} />

  return <Card>
    <p className="ui-muted">{i18n.t("caseIntakeUi.description")}</p>
    <label className="ui-field"><span>{i18n.t("caseIntakeUi.categoryRequired")}</span><FieldSelect aria-label={i18n.t("caseIntakeUi.category")} value={businessCategory} onChange={(event) => changeCategory(event.target.value as typeof businessCategory)} disabled={state === 'loading'}><option value="">{i18n.t("caseIntakeUi.chooseCategory")}</option>{availableCategories.map(category => <option key={category} value={category}>{category === 'international_school' ? i18n.t("caseIntakeUi.international") : i18n.t("caseIntakeUi.local")}</option>)}</FieldSelect></label>
    {businessCategory && options?.students.length === 0 ? <Notice>{i18n.t("caseIntakeUi.noStudents")}</Notice> : null}
    <label className="ui-field"><span>{i18n.t("caseIntakeUi.studentRequired")}</span><FieldSelect aria-label={i18n.t("caseIntakeUi.student")} value={studentId} onChange={(event) => setStudentId(event.target.value)}><option value="">{i18n.t("caseIntakeUi.chooseStudent")}</option>{options?.students.map((item) => <option key={item.id} value={item.id}>{item.display_name}</option>)}</FieldSelect></label>
    <label className="ui-field"><span>{i18n.t("caseIntakeUi.advisorRequired")}</span><FieldSelect aria-label={i18n.t("caseIntakeUi.advisor")} value={advisorId} onChange={(event) => setAdvisorId(event.target.value)}><option value="">{i18n.t("caseIntakeUi.chooseAdvisor")}</option>{options?.advisors.map((item) => <option key={item.id} value={item.id}>{item.display_name}</option>)}</FieldSelect></label>
    <label className="ui-field"><span>{i18n.t("caseIntakeUi.source")}</span><FieldSelect value={sourceId} onChange={(event) => setSourceId(event.target.value)}><option value="">{i18n.t("caseIntakeUi.noneOption")}</option>{options?.referral_sources.map((item) => <option key={item.id} value={item.id}>{item.display_name}</option>)}</FieldSelect></label>
    <div className="ui-grid">
      <label className="ui-field"><span>{i18n.t("caseIntakeUi.intakeYearRequired")}</span><FieldInput type="number" min="2000" max="2200" value={intakeYear} onChange={(event) => setIntakeYear(event.target.value)} /></label>
      <label className="ui-field"><span>{i18n.t("caseIntakeUi.admissionTypeRequired")}</span><FieldSelect value={admissionType} onChange={(event) => setAdmissionType(event.target.value as typeof admissionType)}><option value="entry">{i18n.t("caseIntakeUi.entry")}</option><option value="transfer">{i18n.t("caseIntakeUi.transfer")}</option></FieldSelect></label>
    </div>
    <label className="ui-field"><span>{i18n.t("caseIntakeUi.signedAtRequired")}</span><FieldInput ref={signedAtInput} type="datetime-local" value={signedAt} onChange={(event) => setSignedAt(event.target.value)} onInput={(event) => setSignedAt(event.currentTarget.value)} onBlur={(event) => setSignedAt(event.currentTarget.value)} /></label>
    <div className="ui-inset">{i18n.t("caseIntakeUi.preview")}{selectedStudent?.display_name ?? i18n.t("caseIntakeUi.noStudent")} · {selectedAdvisor?.display_name ?? i18n.t("caseIntakeUi.noAdvisor")} · {selectedSource?.display_name ?? i18n.t("caseIntakeUi.noSource")} · {intakeYear} · {admissionType === 'entry' ? i18n.t("caseIntakeUi.entry") : i18n.t("caseIntakeUi.transfer")} · {formatHongKong(signedAt)}</div>
    {problems.length > 0 ? <Notice warning><strong>{i18n.t("caseIntakeUi.problem.title")}</strong><ul className="mt-1">{problems.map(problem => <li key={problem}>{problem}</li>)}</ul></Notice> : null}
    <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
      <Link href={studentId ? `/students/${studentId}` : '/cases'} className="ui-button ui-secondary">{i18n.t("caseIntakeUi.cancel")}</Link>
      <Button type="button" variant="primary" onClick={() => void submit()} disabled={state === 'loading' || !businessCategory || !selectedStudent || !selectedAdvisor}>{i18n.t("caseIntakeUi.create")}</Button>
    </div>
  </Card>
}

function formatHongKong(value: string) {
  if (!value) return i18n.t("caseIntakeUi.notFilled")
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return i18n.t("caseIntakeUi.invalidFormat")
  return formatHkDateTime(parsed)
}

/** Request field → form label key, for the server's `field_errors`. */
const FIELD_LABELS: Readonly<Record<string, string>> = {
  student_id: "caseIntakeUi.student",
  primary_advisor_role_binding_id: "caseIntakeUi.advisor",
  referral_source_id: "caseIntakeUi.source",
  intake_year: "caseIntakeUi.problem.intakeYearLabel",
  admission_type: "caseIntakeUi.problem.admissionTypeLabel",
  signed_at: "caseIntakeUi.problem.signedAtLabel",
}

function intakeProblems(input: { businessCategory: string; student: boolean; advisor: boolean; intakeYear: string; signedAt: string }): readonly string[] {
  const problems: string[] = []
  if (!input.businessCategory) problems.push(i18n.t("caseIntakeUi.problem.category"))
  if (!input.student) problems.push(i18n.t("caseIntakeUi.problem.student"))
  if (!input.advisor) problems.push(i18n.t("caseIntakeUi.problem.advisor"))
  if (!/^\d{4}$/.test(input.intakeYear.trim()) || Number(input.intakeYear) < 2000 || Number(input.intakeYear) > 2200) problems.push(i18n.t("caseIntakeUi.problem.intakeYear"))
  if (!input.signedAt || Number.isNaN(new Date(`${input.signedAt}+08:00`).getTime())) problems.push(i18n.t("caseIntakeUi.problem.signedAt"))
  return problems
}

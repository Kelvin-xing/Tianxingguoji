'use client'
import i18n from "i18next";
import Link from 'next/link'
import { TaskStatePill } from '@/components/tasks/task-ui'
import { TASK_STATES, type TaskState } from '@/modules/tasks/public'
import { decodeWorkspaceAuth } from '@/components/layout/workspace-navigation'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Page, PageHeader, Card, Hero, Button, Tag, Chips, Empty, Notice } from '@/components/ui/standard'
import { ApiClientError, expectRecord, expectString, requestApi } from '@/lib/api/client'
import { formatHkDateTime } from "@/components/ui/format-date";
interface DashboardCase {
  readonly case_id: string
  readonly summary?: {
    readonly case_number: string
    readonly student_display_name: string
    readonly stage: string
    readonly blocker_count: number
    readonly next_action: string | null
    readonly next_action_due_at_ms: number | null
  }
  readonly tasks?: { readonly open_count: number }
  readonly communications?: { readonly unread_count: number }
}
interface DashboardTask { readonly id: string; readonly title: string; readonly due_at: string; readonly state: TaskState; readonly assignee_label: string | null }
interface DashboardData {
  readonly audience?: "case_workspace" | "assigned_task"
  readonly visible_tasks?: readonly DashboardTask[]
  readonly source_captured_at_ms: number
  readonly stale: boolean
  readonly cases: readonly DashboardCase[]
}
const STAGE_LABELS = (): Readonly<Record<string, string>> => ({
  signed: i18n.t("todayUi.stage.signed"),
  background_collection: i18n.t("todayUi.stage.background_collection"),
  school_selection_confirmed: i18n.t("todayUi.stage.school_selection_confirmed"),
  interview_preparation: i18n.t("todayUi.stage.interview_preparation"),
  application_in_progress: i18n.t("todayUi.stage.application_in_progress"),
  application_submitted: i18n.t("todayUi.stage.application_submitted"),
  awaiting_result: i18n.t("todayUi.stage.awaiting_result"),
  offer_confirmed: i18n.t("todayUi.stage.offer_confirmed"),
  closed: i18n.t("todayUi.stage.closed"),
})
const ACTION_LABELS = (): Readonly<Record<string, string>> => ({
  'Review assessment': i18n.t("todayUi.action.review_assessment"),
  'Complete assessment': i18n.t("todayUi.action.complete_assessment"),
  'Confirm shortlist': i18n.t("todayUi.action.confirm_shortlist"),
  'Prepare application': i18n.t("todayUi.action.prepare_application"),
  'Submit application': i18n.t("todayUi.action.submit_application"),
  'Prepare interview': i18n.t("todayUi.action.prepare_interview"),
})
type TodayState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: DashboardData }
  | { readonly status: 'empty' }
  | { readonly status: 'denied' }
  | { readonly status: 'stale' }
  | { readonly status: 'unavailable'; readonly requestId: string | null }
  | { readonly status: 'error'; readonly requestId: string | null }
type TodayFocus = 'cases' | 'blockers' | 'tasks' | 'notifications'
const FOCUS_VIEW = (): Readonly<Record<TodayFocus, Readonly<{
  title: string
  detail: string
  empty: string
  href: '/cases' | '/tasks' | '/notifications'
}>>> => ({
  cases: {
    title: i18n.t("todayUi.focus.cases"),
    detail: i18n.t("todayUi.focus.casesDetail"),
    empty: i18n.t("todayUi.focus.casesEmpty"),
    href: '/cases',
  },
  blockers: {
    title: i18n.t("todayUi.focus.blockers"),
    detail: i18n.t("todayUi.focus.blockersDetail"),
    empty: i18n.t("todayUi.focus.blockersEmpty"),
    href: '/cases',
  },
  tasks: {
    title: i18n.t("todayUi.focus.tasks"),
    detail: i18n.t("todayUi.focus.tasksDetail"),
    empty: i18n.t("todayUi.focus.tasksEmpty"),
    href: '/tasks',
  },
  notifications: {
    title: i18n.t("todayUi.focus.notifications"),
    detail: i18n.t("todayUi.focus.notificationsDetail"),
    empty: i18n.t("todayUi.focus.notificationsEmpty"),
    href: '/notifications',
  },
})
export default function TodayPage() {
  return <TodayContent />
}
function TodayContent() {
  useTranslation();
  const [state, setState] = useState<TodayState>({ status: 'loading' })
  const [displayName, setDisplayName] = useState('')
  const [capabilities, setCapabilities] = useState<readonly string[]>([])
  useEffect(() => {
    const controller = new AbortController()
    requestApi({ path: '/api/v1/auth/me', signal: controller.signal }, decodeWorkspaceAuth)
      .then(auth => { if (!controller.signal.aborted) { setDisplayName(auth.nickname ?? ''); setCapabilities(auth.capabilities) } })
      .catch(() => { /* Keep the existing generic greeting when profile data is unavailable. */ })
    return () => controller.abort()
  }, [])
  const [focus, setFocus] = useState<TodayFocus>('cases')
  const load = useCallback(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    requestApi({ path: '/api/v1/dashboard/cases', signal: controller.signal }, decodeDashboardData)
      .then((data) => setState(data.cases.length === 0 && (data.visible_tasks?.length ?? 0) === 0 ? { status: 'empty' } : data.stale ? { status: 'stale' } : { status: 'ready', data }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const apiError = error instanceof ApiClientError ? error : null
        if (apiError?.status === 401 || apiError?.status === 403) return setState({ status: 'denied' })
        if (apiError?.status === 503 || apiError?.code === 'SERVICE_UNAVAILABLE') return setState({ status: 'unavailable', requestId: apiError.requestId })
        if (apiError?.code === 'STALE_VERSION' || apiError?.code === 'CONFLICT') return setState({ status: 'stale' })
        setState({ status: 'error', requestId: apiError?.requestId ?? null })
      })
    return () => controller.abort()
  }, [])
  useEffect(() => {
    // Start after the effect returns; load() sets state synchronously for manual refreshes.
    let active = true
    let abort: (() => void) | undefined
    queueMicrotask(() => { if (active) abort = load() })
    return () => { active = false; abort?.() }
  }, [load])
  if (state.status === 'empty') return <TodayWelcome displayName={displayName} capabilities={capabilities} />
  if (state.status !== 'ready') {
    const views = {
      loading: [i18n.t("todayUi.state.loading"), i18n.t("todayUi.state.loadingDetail")],
      denied: [i18n.t("todayUi.state.denied"), i18n.t("todayUi.state.deniedDetail")],
      stale: [i18n.t("todayUi.state.stale"), i18n.t("todayUi.state.staleDetail")],
      unavailable: [i18n.t("todayUi.state.unavailable"), i18n.t("todayUi.state.retryLater")],
      error: [i18n.t("todayUi.state.error"), i18n.t("todayUi.state.errorDetail")],
    }
    const [title, description] = views[state.status]
    return <Page>
      <PageHeader title={i18n.t("todayUi.title")} />
      <Card>
        <Notice warning={['denied', 'stale', 'unavailable', 'error'].includes(state.status)}><strong>{title}</strong><p>{description}</p></Notice>
        {['stale', 'unavailable', 'error'].includes(state.status) && <Button onClick={load}>{i18n.t("todayUi.reload")}</Button>}
        {state.status === 'denied' && <Link className="ui-button ui-secondary" href="/tasks">{i18n.t("todayUi.viewTasks")}</Link>}
        {'requestId' in state && state.requestId && <p className="ui-muted">{state.requestId}</p>}
      </Card>
    </Page>
  }
  return <TodayReady displayName={displayName} data={state.data} onRefresh={load} focus={focus} onFocus={setFocus} />
}
// First-run view: nothing to handle yet, so offer the actions this account is allowed to start.
const START_ACTIONS = [
  { key: 'newStudent', href: '/students/new', capability: 'students.create' },
  { key: 'newCase', href: '/cases/new', capability: 'cases.create' },
  { key: 'schools', href: '/school-directory', capability: 'school_directory.manage' },
  { key: 'tasks', href: '/tasks', capability: 'tasks.read' },
] as const
function TodayWelcome({ displayName, capabilities }: { readonly displayName: string; readonly capabilities: readonly string[] }) {
  const { t } = useTranslation()
  const actions = START_ACTIONS.filter(action => capabilities.includes(action.capability))
  return <Page>
    <Hero>
      <div><p>{todayDate()}</p><h1>{displayName ? t('ui.todayGreetingNamed', { name: displayName }) : t('ui.todayGreeting')}</h1><p>{t('todayUi.state.emptyDetail')}</p></div>
    </Hero>
    {actions.length > 0 && <section className="ui-stack" aria-labelledby="today-start">
      <h2 id="today-start">{t('todayUi.start.title')}</h2>
      <div className="ui-grid ui-start-grid">
        {actions.map(action => <Link key={action.key} className="ui-card ui-start-card" href={action.href}>
          <strong>{t(`todayUi.start.${action.key}`)}</strong>
          <span className="ui-muted">{t(`todayUi.start.${action.key}Detail`)}</span>
        </Link>)}
      </div>
    </section>}
  </Page>
}
function todayDate(): string {
  return new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-GB' : 'zh-HK', { dateStyle: 'full', timeZone: 'Asia/Hong_Kong' }).format(new Date())
}
function TodayReady({ displayName, data, onRefresh, focus, onFocus }: { readonly displayName: string; readonly data: DashboardData; readonly onRefresh: () => void; readonly focus: TodayFocus; readonly onFocus: (focus: TodayFocus) => void }) {
  const blockers = data.cases.reduce((total, item) => total + (item.summary?.blocker_count ?? 0), 0)
  const taskOnly = data.audience === 'assigned_task'
  const tasks = data.visible_tasks === undefined
    ? data.cases.reduce((total, item) => total + (item.tasks?.open_count ?? 0), 0)
    : data.visible_tasks.filter(task => !['completed', 'cancelled', 'rejected'].includes(task.state)).length
  const unread = data.cases.reduce((total, item) => total + (item.communications?.unread_count ?? 0), 0)
  const visibleCases = data.cases.filter((item) => {
    if (focus === 'blockers') return (item.summary?.blocker_count ?? 0) > 0
    if (focus === 'tasks') return (item.tasks?.open_count ?? 0) > 0
    if (focus === 'notifications') return (item.communications?.unread_count ?? 0) > 0
    return true
  })
  const view = FOCUS_VIEW()[focus]
  const { t } = useTranslation()
  const next = visibleCases.filter(item => item.summary?.next_action).sort((a, b) => (a.summary?.next_action_due_at_ms ?? Infinity) - (b.summary?.next_action_due_at_ms ?? Infinity))
  return <Page>
    <Hero>
      <div><p>{todayDate()}</p><h1>{displayName ? t('ui.todayGreetingNamed', { name: displayName }) : t('ui.todayGreeting')}</h1><p>{t(taskOnly ? 'adminUi.taskSummary' : 'ui.todaySummary')}</p></div>
      <div className="ui-metrics">
        {(taskOnly ? [['tasks', t('todayTrial.assignedTasks'), data.visible_tasks?.length ?? 0]] : [['cases', i18n.t("todayUi.focus.cases"), data.cases.length], ['tasks', i18n.t("todayUi.metric.tasks"), tasks], ['blockers', i18n.t("todayUi.metric.blockers"), blockers]]).map(([key, label, count]) => <button className="ui-metric" key={String(key)} onClick={() => onFocus(key as TodayFocus)}><strong>{count}</strong><span>{label}</span></button>)}
      </div>
    </Hero>
    <div className="ui-actions"><Button onClick={onRefresh}>{i18n.t("todayUi.reload")}</Button></div>
    {!taskOnly && <Chips
      label={i18n.t("todayUi.summary")}
      value={focus}
      onChange={v => onFocus(v as TodayFocus)}
      items={Object.entries(FOCUS_VIEW()).map(([value, v]) => ({ value, label: v.title }))} />}
    <div className="ui-columns">
      <Card title={t(data.visible_tasks === undefined ? 'ui.todayNext' : 'todayTrial.visibleTasks')}>
        {data.visible_tasks !== undefined ? (data.visible_tasks.length ? data.visible_tasks.map(task => <div className="ui-task-row" key={task.id}>
          <div><strong>{task.title}</strong><TaskStatePill state={task.state} /><p className="ui-muted">{task.assignee_label}</p><p className="ui-muted">{formatDate(Date.parse(task.due_at))}</p></div>
          <Link className="ui-link" href={`/tasks/${task.id}`}>{t('todayTrial.openTask')}</Link>
        </div>) : <Empty title={t('todayTrial.noTasks')} />) : next.length ? <><div className="ui-next">
          <span className="ui-tag primary">{t('ui.nextUp')}</span>
          <h2>{next[0].summary?.next_action_due_at_ms ? formatDate(next[0].summary.next_action_due_at_ms) : t('ui.noDueTime')}</h2>
          <h2>{actionLabel(next[0].summary!.next_action!)}</h2>
          <p>{next[0].summary?.student_display_name}</p>
          <Link className="ui-button ui-secondary" href={`/cases/${next[0].case_id}`}>{t('ui.openCase')}</Link>
        </div>{next.slice(1).map(item => <div className="ui-task-row" key={item.case_id}>
          <div>
            <strong>{actionLabel(item.summary!.next_action!)}</strong>
            <p className="ui-muted">{item.summary?.student_display_name}{item.summary?.next_action_due_at_ms ? ` · ${formatDate(item.summary.next_action_due_at_ms)}` : ''}</p>
          </div>
          <Link className="ui-link" href={`/cases/${item.case_id}`}>{t('ui.openCase')}</Link>
        </div>)}</> : <Empty title={t('ui.noNextAction')} />}
        <p className="ui-muted">{i18n.t("todayUi.capturedAt")}{formatDate(data.source_captured_at_ms)}</p>
      </Card>
      {!taskOnly && <div className="ui-stack">
        <div className="ui-row"><h2>{view.title}</h2><Tag>{i18n.t('todayUi.unread', { count: unread })}</Tag><Link href={view.href} className="ui-link">{i18n.t("todayUi.viewAll")}</Link></div>
        {visibleCases.map(item => <Link href={`/cases/${item.case_id}`} key={item.case_id}>
          <Card>
            <div className="ui-row">
              <strong>{item.summary?.student_display_name ?? i18n.t("todayUi.caseSummary")}</strong>
              <Tag tone={item.summary?.blocker_count ? 'warning' : 'primary'}>{item.summary ? stageLabel(item.summary.stage) : i18n.t("todayUi.summaryTag")}</Tag>
            </div>
            <span className="ui-muted">{item.summary?.case_number ?? i18n.t("todayUi.authorisedCase")}</span>
            {!!item.summary?.blocker_count && <p>{i18n.t('todayUi.blockerCount', { count: item.summary.blocker_count })}</p>}
          </Card>
        </Link>)}
        {!visibleCases.length && <Empty title={view.empty} />}
      </div>}
    </div>
  </Page>
}
function stageLabel(value: string): string {
  return STAGE_LABELS()[value] ?? (/[\u3400-\u9fff]/.test(value) ? value : i18n.t("todayUi.currentStage"))
}
function actionLabel(value: string): string {
  return ACTION_LABELS()[value] ?? (/[\u3400-\u9fff]/.test(value) ? value : i18n.t("todayUi.pendingItem"))
}
function decodeDashboardData(value: unknown): DashboardData {
  const record = expectRecord(value)
  if (typeof record.source_captured_at_ms !== 'number' || !Number.isFinite(record.source_captured_at_ms) || typeof record.stale !== 'boolean' || !Array.isArray(record.cases)) throw new TypeError('Invalid dashboard projection.')
  const cases = record.cases.map((item) => {
    const candidate = expectRecord(item)
    const caseId = expectString(candidate.case_id)
    const summary = candidate.summary === undefined ? undefined : decodeSummary(candidate.summary)
    const tasks = candidate.tasks === undefined ? undefined : { open_count: decodeCount(candidate.tasks, 'open_count') }
    const communications = candidate.communications === undefined ? undefined : { unread_count: decodeCount(candidate.communications, 'unread_count') }
    return { case_id: caseId, summary, tasks, communications }
  })
  const audience = record.audience
  if (audience !== undefined && audience !== 'case_workspace' && audience !== 'assigned_task') throw new TypeError('Invalid dashboard audience.')
  const visibleTasks = record.visible_tasks === undefined ? undefined : (() => {
    if (!Array.isArray(record.visible_tasks)) throw new TypeError('Invalid dashboard tasks.')
    return record.visible_tasks.map(value => {
      const task = expectRecord(value)
      const due = expectString(task.due_at)
      if (!Number.isFinite(Date.parse(due))) throw new TypeError('Invalid task date.')
      if (!(TASK_STATES as readonly string[]).includes(String(task.state))) throw new TypeError('Invalid task state.')
      return { id: expectString(task.id), title: expectString(task.title), due_at: due,
        state: task.state as TaskState, assignee_label: task.assignee_label === null ? null : expectString(task.assignee_label) }
    })
  })()
  if (audience === 'assigned_task' && cases.length !== 0) throw new TypeError('Task-only dashboard must not contain cases.')
  return { source_captured_at_ms: record.source_captured_at_ms, stale: record.stale, cases, audience, visible_tasks: visibleTasks }
}
function decodeSummary(value: unknown): DashboardCase['summary'] {
  const record = expectRecord(value)
  if (typeof record.case_number !== 'string' || typeof record.student_display_name !== 'string' || typeof record.stage !== 'string' || typeof record.blocker_count !== 'number' || !Number.isSafeInteger(record.blocker_count) || (record.next_action !== null && typeof record.next_action !== 'string')) throw new TypeError('Invalid dashboard summary.')
  return { case_number: record.case_number, student_display_name: record.student_display_name, stage: record.stage, blocker_count: record.blocker_count, next_action: record.next_action, next_action_due_at_ms: typeof record.next_action_due_at_ms === 'number' ? record.next_action_due_at_ms : null }
}
function decodeCount(value: unknown, field: 'open_count' | 'unread_count'): number {
  const record = expectRecord(value)
  if (typeof record[field] !== 'number' || !Number.isSafeInteger(record[field]) || record[field] < 0) throw new TypeError('Invalid dashboard count.')
  return record[field]
}
function formatDate(value: number): string {
  return formatHkDateTime(value)
}

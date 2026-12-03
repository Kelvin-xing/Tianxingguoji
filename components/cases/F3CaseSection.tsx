'use client'

import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import Link from 'next/link'
import { SchoolResultForm } from './SchoolResultForm'
import { listTasks, type CaseWorkspaceTask } from '@/modules/tasks/client'
import { useTranslation } from 'react-i18next'
import { Button, Card, ConfirmButton, Empty, Notice, Table, Tag, CopyText } from '@/components/ui/standard'
import { useCallback, useEffect, useState } from 'react'
import { getCaseF3, completeCaseAction } from '@/components/tasks/f3-client'
import { LoadingState } from '@/components/states/WorkspaceState'

export function F3CaseSection({ caseId, section }: { readonly caseId: string; readonly section: 'applications' | 'interviews' | 'close' }) {
  const { t } = useTranslation();
  const [tasks, setTasks] = useState<readonly CaseWorkspaceTask[]>([]);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [state, setState] = useState<'loading'|'ready'|'empty'|'unavailable'|'error'>('loading');
  const load = useCallback(() => {
    if (section === 'close') { setState('ready'); return; }
    setState('loading');
    void Promise.all([getCaseF3(caseId, section), listTasks(caseId)]).then(([value, taskView]) => {
      if (taskView.audience !== 'case_workspace') throw new Error('case_task_access_required');
      setTasks(taskView.tasks);
      setData(value);
      setState(Array.isArray(value.items) && value.items.length ? 'ready' : 'empty');
    }).catch(() => setState('unavailable'));
  }, [caseId, section]);
  useEffect(() => { queueMicrotask(load); }, [load]);
  if (section === 'close') {
    if (state === 'loading') return <LoadingState title={i18n.t("caseUi.f3.loading")} />;
    return <ClosePanel caseId={caseId} />;
  }
  return <Card title={i18n.t(section === 'interviews' ? 'caseUi.f3.interviewsTitle' : 'caseUi.f3.applicationsTitle')}>
    {state === 'loading' ? <Notice>{i18n.t("caseUi.f3.loading")}</Notice> : null}
    {state === 'unavailable' || state === 'error' ? <Notice warning>
      {state === 'error' ? i18n.t("caseUi.f3.loadFailed") : i18n.t("caseUi.f3.unavailable")}
      <Button className="ui-fit" onClick={load}>{i18n.t("caseUi.list.reload")}</Button>
    </Notice> : null}
    {state === 'empty' ? <Empty title={section === 'interviews' ? i18n.t("caseUi.f3.noInterviews") : i18n.t("caseUi.f3.noTargets")} detail={i18n.t("caseUi.f3.emptyDetail")} /> : null}
    {state === 'ready' ? <Table headings={[t('caseUi.schoolColumn'), t('caseUi.statusColumn'), t('caseUi.taskColumn'), t('caseUi.actionsColumn')]}>
      {(data?.items as readonly Record<string, unknown>[]).map((item) => { const task = tasks.find(row => row.school_target_id === item.target_id && row.task_kind === 'application_prepare_submit'); return <tr key={String(item.target_id)}>
        <td><strong>{String(item.school_name ?? item.schoolName ?? i18n.t("caseUi.f3.schoolFallback"))}</strong></td>
        <td><Tag>{itemStateLabel(String(item.state ?? ''))}</Tag></td>
        <td>{task ? <Link className="ui-link" href={`/tasks/${task.id}`}>{itemStateLabel(task.state)}</Link> : t('caseFlow.noTask')}</td>
        <td><div className="ui-actions">
          {task && item.state === 'preparing' && task.allowed_actions.some(action => action === 'accept' || action === 'complete') ? <Link className="ui-link" href={`/tasks/${task.id}`}>{t('caseFlow.submit')}</Link> : null}
          {data?.can_record_interview === true && item.state === 'submitted' ? <Link className="ui-link" href={`/cases/${caseId}/interviews`}>{t('caseFlow.interview')}</Link> : null}
          {task ? <Link className="ui-link" href={`/tasks/${task.id}`}>{t('caseFlow.viewTask')}</Link> : null}
          {data?.can_record_interview === true && ['submitted','interview','waitlisted'].includes(String(item.state)) ? <SchoolResultForm caseId={caseId} targetId={String(item.target_id)} version={Number(item.record_version)} state={String(item.state)} onSaved={load}/> : null}
        </div></td>
      </tr>; })}
    </Table> : null}
  </Card>;
}

function ClosePanel({ caseId }: { readonly caseId: string }) {
  const [notice, setNotice] = useState<{ readonly text: Copy; readonly failed: boolean } | null>(null);
  // `busy` blocks a second request while the first is in flight; `closed` keeps the button off afterwards.
  const [phase, setPhase] = useState<'idle' | 'busy' | 'closed'>('idle');
  const close = () => {
    if (phase !== 'idle') return;
    setPhase('busy');
    setNotice(null);
    void completeCaseAction(caseId, 'close', { reason: 'founder_case_close' })
      .then(() => { setPhase('closed'); setNotice({ text: copy("caseUi.f3.closed"), failed: false }); })
      .catch(() => { setPhase('idle'); setNotice({ text: copy("caseUi.f3.closeFailed"), failed: true }); });
  };
  return <Card title={i18n.t("caseUi.f3.closeTitle")}>
    <p className="ui-muted">{i18n.t("caseUi.f3.closeHint")}</p>
    {notice ? <Notice warning={notice.failed}><CopyText value={notice.text} /></Notice> : null}
    <div className="ui-actions">
      <ConfirmButton variant="primary" disabled={phase !== 'idle'} aria-busy={phase === 'busy'} confirmation={i18n.t("caseUi.f3.closeTitle")} confirmationDetail={<p>{i18n.t("caseUi.f3.closeHint")}</p>} onClick={close}>{i18n.t("caseUi.f3.closeTitle")}</ConfirmButton>
      <Link className="ui-button ui-secondary" href={`/cases/${caseId}`}>{i18n.t("caseUi.f3.backToCase")}</Link>
    </div>
  </Card>;
}

function itemStateLabel(value: string): string {
  const labels: Readonly<Record<string, string>> = { candidate: i18n.t("caseUi.targetState.candidate"), preparing: i18n.t("caseUi.targetState.preparing"), submitted: i18n.t("caseUi.targetState.submitted"), interview: i18n.t("caseUi.targetState.interview"), waitlisted: i18n.t("caseUi.targetState.waitlisted"), accepted: i18n.t("caseUi.targetState.accepted"), withdrawn: i18n.t("caseUi.targetState.withdrawn"), offer_confirmed: i18n.t("caseUi.targetState.offer_confirmed"), offer_declined: i18n.t("caseUi.targetState.offer_declined"), awaiting_reassignment: i18n.t("caseUi.targetState.awaiting_reassignment"), pending: i18n.t("caseUi.targetState.pending"), in_progress: i18n.t("caseUi.targetState.in_progress"), completed: i18n.t("caseUi.targetState.completed"), rejected: i18n.t("caseUi.targetState.rejected"), cancelled: i18n.t("caseUi.targetState.cancelled"), not_started: i18n.t("caseUi.targetState.not_started"), created: i18n.t("caseUi.targetState.created"), assigned: i18n.t("caseUi.targetState.assigned") };
  return labels[value] ?? (/[\u3400-\u9fff]/.test(value) ? value : i18n.t("caseUi.targetState.unknown"));
}

"use client";
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useEffect, useState, useRef, type FormEvent } from "react";
import Link from "next/link";
import { Button, Card, Empty, FieldInput, FieldSelect, Notice, Tag, TextArea, CopyText } from "@/components/ui/standard";
import { useTranslation } from "react-i18next";
import { getSchoolTargets, recordInterviewInvitation, resumeInterviewTask, type SchoolTargetsView, type InterviewInvitationInput } from "@/modules/cases/client";
import { listCaseDocuments, type DocumentListItem } from "@/modules/documents/client";
import { ApiClientError } from "@/lib/api/client";
export function InterviewInvitationsPanel({ caseId }: {
    readonly caseId: string;
}) {
    const { t } = useTranslation();
    const [editing, setEditing] = useState(false);
    const [view, setView] = useState<SchoolTargetsView | null>(null), [files, setFiles] = useState<readonly DocumentListItem[]>([]);
    const [notice, setNotice] = useState<Copy | null>(null), [loading, setLoading] = useState(true), [pending, setPending] = useState(false);
    const [targetId, setTargetId] = useState(""), [time, setTime] = useState(""), [documentId, setDocumentId] = useState(""), [confirmed, setConfirmed] = useState(false);
    const [method, setMethod] = useState(""), [language, setLanguage] = useState(""), [requirements, setRequirements] = useState(""), [background, setBackground] = useState("");
    const [retrying, setRetrying] = useState(false);
    const attempt = useRef<{
        targetId: string;
        input: InterviewInvitationInput;
        key: string;
    } | null>(null);
    const busy = useRef(false);
    useEffect(() => {
        const controller = new AbortController();
        Promise.all([getSchoolTargets(caseId, controller.signal), listCaseDocuments(caseId, controller.signal)]).then(([targets, documents]) => {
            if (controller.signal.aborted)
                return;
            setView(targets);
            setFiles(documents.documents.filter(file => file.lifecycle_state === 'active' && file.has_active_version));
        }).catch(() => { if (!controller.signal.aborted)
            setNotice(copy("caseUi.interview.loadFailed")); })
            .finally(() => { if (!controller.signal.aborted)
            setLoading(false); });
        return () => controller.abort();
    }, [caseId]);
    function changed() { setRetrying(false); attempt.current = null; setConfirmed(false); setNotice(null); }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (busy.current || !confirmed || !view)
            return;
        const target = view.items.find(item => item.target_id === targetId);
        if (!target)
            return;
        if (!attempt.current) {
            const date = new Date(`${time}:00+08:00`);
            if (!Number.isFinite(date.getTime())) {
                setNotice(copy("caseUi.interview.timeRequired"));
                return;
            }
            attempt.current = { targetId, input: { expected_record_version: target.record_version, interview_at: date.toISOString(), invitation_document_id: documentId, interview_method: method.trim(), interview_language: language.trim(), coaching_requirements: requirements.trim(), background_summary: background.trim() }, key: crypto.randomUUID() };
        }
        busy.current = true;
        setPending(true);
        setNotice(null);
        try {
            const command = attempt.current;
            const result = await recordInterviewInvitation(caseId, command.targetId, command.input, command.key);
            if (result.interview_task === 'pending') {
                setRetrying(true);
                setNotice(copy("caseUi.interview.taskPending"));
                return;
            }
            setView(await getSchoolTargets(caseId));
            setRetrying(false);
            attempt.current = null;
            setTargetId("");
            setTime("");
            setDocumentId("");
            setConfirmed(false);
            setNotice(copy("caseUi.interview.created"));
        }
        catch (error) {
            if (error instanceof ApiClientError && ['STALE_VERSION', 'FORBIDDEN', 'NOT_FOUND', 'VALIDATION_FAILED', 'CONFLICT'].includes(error.code)) {
                attempt.current = null;
                setConfirmed(false);
                setNotice(error.code === 'STALE_VERSION' ? copy("caseUi.interview.stale") : error.code === 'VALIDATION_FAILED' ? copy("caseUi.interview.validation") : copy("caseUi.interview.conflict"));
            }
            else
                setNotice(copy("caseUi.interview.unavailable"));
        }
        finally {
            busy.current = false;
            setPending(false);
        }
    }
    async function recover(target: string) {
        if (busy.current)
            return;
        busy.current = true;
        setPending(true);
        setNotice(null);
        try {
            const result = await resumeInterviewTask(caseId, target);
            setNotice(result === 'completed' ? copy("caseUi.interview.taskReady") : copy("caseUi.interview.taskFailed"));
        }
        catch {
            setNotice(copy("caseUi.interview.recoverFailed"));
        }
        finally {
            busy.current = false;
            setPending(false);
        }
    }
    if (loading)
        return <Card title={i18n.t("caseUi.interview.title")}><Notice>{i18n.t("caseUi.interview.loading")}</Notice></Card>;
    return <Card title={i18n.t("caseUi.interview.title")} editing={editing} action={view?.can_record_interview && view.items.some(item => item.state === 'submitted') ? <Button variant="text" disabled={pending} onClick={() => setEditing(!editing)}>{t(editing ? 'ui.cancel' : 'caseUi.registerInterview')}</Button> : undefined}>
    <p className="ui-muted">{i18n.t("caseUi.interview.hint")}</p>
    {notice ? <Notice><CopyText value={notice} /></Notice> : null}
    {view?.items.filter(item => item.state === 'interview').map(item => <div className="ui-inset ui-actions" key={item.target_id}><strong>{item.school_name}</strong><Tag tone="primary">{i18n.t("caseUi.interview.registered")}</Tag>{view.can_record_interview ? <Button type="button" disabled={pending} variant="secondary" onClick={() => void recover(item.target_id)}>{i18n.t("caseUi.interview.recover")}</Button> : null}</div>)}
    {view?.can_record_interview && view.items.some(item => item.state === 'submitted') ? editing ? <form onSubmit={submit} className="space-y-4" aria-busy={pending}>
      <label className="ui-field">{i18n.t("caseUi.interview.school")}<FieldSelect aria-label={i18n.t("caseUi.interview.school")} required disabled={pending} value={targetId} onChange={e => { changed(); setTargetId(e.target.value); }}>
        <option value="">{i18n.t("caseUi.interview.chooseSchool")}</option>{view.items.filter(item => item.state === 'submitted').map(item => <option key={item.target_id} value={item.target_id}>{item.school_name}</option>)}
      </FieldSelect></label>
      <label className="ui-field">{i18n.t("caseUi.interview.time")}<FieldInput required disabled={pending} type="datetime-local" value={time} onChange={e => { changed(); setTime(e.target.value); }}/></label>
      <p className="ui-muted">{i18n.t("caseUi.interview.briefHint")}</p>
      <label className="ui-field">{i18n.t("caseUi.interview.method")}<FieldInput required maxLength={200} disabled={pending} value={method} onChange={e => { changed(); setMethod(e.target.value); }}/></label>
      <label className="ui-field">{i18n.t("caseUi.interview.language")}<FieldInput required maxLength={200} disabled={pending} value={language} onChange={e => { changed(); setLanguage(e.target.value); }}/></label>
      <label className="ui-field">{i18n.t("caseUi.interview.coaching")}<TextArea aria-label={i18n.t("caseUi.interview.coaching")} required maxLength={1500} rows={3} disabled={pending} value={requirements} onChange={e => { changed(); setRequirements(e.target.value); }}/></label>
      <label className="ui-field">{i18n.t("caseUi.interview.background")}<TextArea aria-label={i18n.t("caseUi.interview.background")} required maxLength={1500} rows={3} disabled={pending} value={background} onChange={e => { changed(); setBackground(e.target.value); }}/></label>
      <label className="ui-field">{i18n.t("caseUi.interview.evidence")}<FieldSelect aria-label={i18n.t("caseUi.interview.evidence")} required disabled={pending} value={documentId} onChange={e => { changed(); setDocumentId(e.target.value); }}>
        <option value="">{i18n.t("caseUi.interview.chooseEvidence")}</option>{files.map(file => <option value={file.id} key={file.id}>{file.display_name}</option>)}
      </FieldSelect></label>
      {!files.length ? <p>{i18n.t("caseUi.interview.uploadFirstBefore")}<Link className="ui-link" href={`/cases/${caseId}/documents`}>{i18n.t("caseUi.interview.caseDocuments")}</Link>{i18n.t("caseUi.interview.uploadFirstAfter")}</p> : null}
      <label className="flex gap-2"><FieldInput type="checkbox" required disabled={pending} checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>{i18n.t("caseUi.interview.confirm")}</label>
      <Button type="submit" variant="primary" disabled={pending}>{pending ? i18n.t("caseUi.interview.saving") : retrying ? i18n.t("caseUi.interview.retry") : i18n.t("caseUi.interview.save")}</Button>
    </form> : <p className="ui-muted">{t('caseUi.interviewStart')}</p> : view ? <Empty title={i18n.t("caseUi.interview.none")}/> : null}

    <Link className="ui-button ui-secondary ui-fit" href="/tasks">{i18n.t("caseUi.interview.viewTask")}</Link>
  </Card>;
}

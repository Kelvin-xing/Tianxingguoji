'use client';
import i18n from "i18next";
import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { Page, PageHeader, Card, Button, Tag, FilledData, Empty, RouteTabs, SystemData, DataList, CopyText } from '@/components/ui/standard';
import { copy, type Copy } from '@/components/ui/copy';
import { useEffect, useRef, useState } from 'react';
import { PendingDeletionRequestControl } from '@/components/crm/PendingDeletionRequestControl';
import { GuardianProfileEditor, StudentProfileEditor } from '@/components/crm/ProfileEditPanel';
import { Icon } from '@/components/workspace/Icon';
import { getWorkspaceAccessSnapshot } from '@/modules/access/client';
import { classifyStudentRequestFailure, getGuardianRelationships, getStudent, type CurrentGuardianRelationship, type StudentDetail, type StudentGuardianItem, } from '@/modules/crm/client';
type EditTarget = {
    readonly kind: 'student';
} | {
    readonly kind: 'guardian';
    readonly guardianId: string;
};
type DetailState = {
    readonly kind: 'loading';
} | {
    readonly kind: 'ready';
    readonly student: StudentDetail;
    readonly relationships: readonly CurrentGuardianRelationship[];
    readonly canManageGuardians: boolean;
    readonly canManageProfiles: boolean;
    readonly canRequestDeletion: boolean;
    readonly canCreateCases: boolean;
} | {
    readonly kind: 'unauthenticated' | 'forbidden' | 'not_found' | 'error';
};
export function StudentDetailView({ studentId }: {
    readonly studentId: string;
}) {
    const { t } = useTranslation();
    const [state, setState] = useState<DetailState>({ kind: 'loading' });
    const [reloadToken, setReloadToken] = useState(0);
    const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
    const [successMessage, setSuccessMessage] = useState<Copy | null>(null);
    const lastEditTrigger = useRef<HTMLButtonElement | null>(null);
    const successNotice = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        const controller = new AbortController();
        Promise.all([
            getStudent(studentId, controller.signal),
            getGuardianRelationships(studentId, controller.signal),
            getWorkspaceAccessSnapshot(controller.signal).catch(() => null),
        ])
            .then(([student, guardianView, access]) => {
            const guardianIds = new Set(student.guardians.map(({ id }) => id));
            if (guardianView.relationships.some(({ guardian }) => !guardianIds.has(guardian.id))) {
                throw new TypeError('Guardian profile data does not match the current relationship view.');
            }
            setState({
                kind: 'ready',
                student,
                relationships: guardianView.relationships,
                canManageGuardians: access?.capabilities.includes('students.guardians.manage') ?? false,
                canManageProfiles: access?.capabilities.includes('students.profiles.manage') ?? false,
                canRequestDeletion: hasCapability(access?.capabilities ?? [], 'students.deletion.request'),
                canCreateCases: hasCapability(access?.capabilities ?? [], 'cases.create'),
            });
        })
            .catch((error: unknown) => {
            if (controller.signal.aborted)
                return;
            const failure = classifyStudentRequestFailure(error);
            if (failure === 'unauthenticated' || failure === 'forbidden' || failure === 'not_found') {
                setState({ kind: failure });
                return;
            }
            setState({ kind: 'error' });
        });
        return () => controller.abort();
    }, [reloadToken, studentId]);
    useEffect(() => {
        if (successMessage !== null && state.kind === 'ready')
            successNotice.current?.focus();
    }, [state, successMessage]);
    function reloadAuthoritative() {
        setEditTarget(null);
        setState({ kind: 'loading' });
        setReloadToken((value) => value + 1);
    }
    function saved(message: Copy) {
        setSuccessMessage(message);
        reloadAuthoritative();
    }
    function beginEdit(target: EditTarget, trigger: HTMLButtonElement) {
        lastEditTrigger.current = trigger;
        setSuccessMessage(null);
        setEditTarget(target);
    }
    function cancelEdit() {
        setEditTarget(null);
        queueMicrotask(() => lastEditTrigger.current?.focus());
    }
    if (state.kind === 'loading')
        return <DetailMessage icon="clock" title={i18n.t("studentUi.detail.loading")} detail={i18n.t("studentUi.wait")}/>;
    if (state.kind === 'unauthenticated')
        return <DetailMessage icon="lock" title={i18n.t("studentUi.form.sessionExpired")} detail={i18n.t("studentUi.detail.sessionExpiredDetail")} href="/login" action={i18n.t("studentUi.form.relogin")}/>;
    if (state.kind === 'forbidden')
        return <DetailMessage icon="shield" title={i18n.t("studentUi.list.denied")} detail={i18n.t("studentUi.detail.deniedDetail")} href="/students" action={i18n.t("studentUi.form.backToList")}/>;
    if (state.kind === 'not_found')
        return <DetailMessage icon="users" title={i18n.t("studentUi.detail.notFound")} detail={i18n.t("studentUi.detail.notFoundDetail")} href="/students" action={i18n.t("studentUi.form.backToList")}/>;
    if (state.kind === 'error')
        return <DetailMessage icon="x" title={i18n.t("studentUi.list.unavailable")} detail={i18n.t("studentUi.form.retryLater")} onRetry={() => { setState({ kind: 'loading' }); setReloadToken((value) => value + 1); }}/>;
    if (state.kind !== 'ready')
        return null;
    const { student, relationships, canManageGuardians, canManageProfiles, canRequestDeletion, canCreateCases } = state;
    const active = student.status === 'active';
    const relationshipsByGuardianId = new Map(relationships.map((relationship) => [relationship.guardian.id, relationship] as const));
    return (<Page>
      <Link href="/students" className="ui-back">{i18n.t("studentUi.list.title")}</Link>
      <PageHeader title={student.displayName} action={active && canCreateCases ? <Link href={`/cases/new?student=${student.id}`} className="ui-button ui-primary"><Icon name="plus" size={15}/>{i18n.t("studentUi.detail.createCase")}</Link> : undefined}>
        <Tag tone={active ? 'primary' : 'warning'}>{active ? i18n.t("studentUi.status.active") : i18n.t("studentUi.status.pending_delete")}</Tag>
      </PageHeader>
      {active && canManageGuardians && <RouteTabs label={t('studentUi.sections')} items={[{ href: `/students/${student.id}`, label: t('studentUi.profile'), current: true }, { href: `/students/${student.id}/guardians`, label: t('studentUi.guardians') }]}/>}

      {!active ? <div className="ui-notice" role="status"><Icon name="lock" size={15}/><span>{i18n.t("studentUi.detail.pendingDeleteNotice")}</span></div> : null}

      <Card title={i18n.t("studentUi.form.studentSection")} editing={active && editTarget?.kind === 'student'} action={<div className="ui-actions">
        {active && canRequestDeletion && <PendingDeletionRequestControl entityType="student" entityId={student.id} status={student.status} recordVersion={student.recordVersion} onRequested={() => saved(copy("studentUi.detail.deletionRequested"))} onReload={reloadAuthoritative}/>}
        {active && canManageProfiles && <Button type="button" variant="text" onClick={event => beginEdit({ kind: 'student' }, event.currentTarget)} disabled={editTarget?.kind === 'student'}>{i18n.t("studentUi.detail.editStudent")}</Button>}
      </div>}>
        {active && editTarget?.kind === 'student'
            ? <StudentProfileEditor student={student} onCancel={cancelEdit} onSaved={() => saved(copy("studentUi.detail.studentSaved"))} onReload={reloadAuthoritative}/>
            : <FilledData missingLabel={count => t('caseUi.missing', { count })} items={[
                    { label: i18n.t("studentUi.form.dateOfBirth"), value: student.dateOfBirth, filled: Boolean(student.dateOfBirth) },
                    { label: i18n.t("studentUi.detail.email"), value: student.contactEmail, filled: Boolean(student.contactEmail) },
                    { label: i18n.t("studentUi.detail.phone"), value: student.contactPhone, filled: Boolean(student.contactPhone) },
                    { label: i18n.t("studentUi.list.updatedAt"), value: formatDate(student.updatedAt), filled: true },
                ]}/>}
      </Card>

      {successMessage ? <div ref={successNotice} className="ui-notice" role="status" tabIndex={-1}><Icon name="check-circle" size={15}/><span><CopyText value={successMessage} /></span></div> : null}

      <Card aria-labelledby="student-guardian-heading">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
          <div><h3 id="student-guardian-heading" className="ui-card-title">{i18n.t("studentUi.detail.guardiansTitle")}</h3><p className="ui-muted">{i18n.t("studentUi.detail.guardiansDetail")}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>{i18n.t("studentUi.detail.guardianCount", { count: student.guardians.length })}</span>
            {active && canManageGuardians ? <Link href={`/students/${student.id}/guardians`} className="ui-button ui-text"><Icon name="settings" size={15}/>{i18n.t("studentUi.detail.manageGuardians")}</Link> : null}
          </div>
        </div>
        {student.guardians.length === 0
            ? <div className="ui-empty">{i18n.t("studentUi.detail.noGuardians")}</div>
            : <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">{student.guardians.map((guardian) => <GuardianSummary key={guardian.id} relationship={relationshipsByGuardianId.get(guardian.id)} guardian={guardian} studentActive={active} canManageProfiles={canManageProfiles} canRequestDeletion={canRequestDeletion} editing={editTarget?.kind === 'guardian' && editTarget.guardianId === guardian.id} onEdit={(trigger) => beginEdit({ kind: 'guardian', guardianId: guardian.id }, trigger)} onCancel={cancelEdit} onSaved={() => saved(copy("studentUi.detail.guardianSaved"))} onDeletionRequested={() => saved(copy("studentUi.detail.guardianDeletionRequested"))} onReload={reloadAuthoritative}/>)}</div>}
      </Card>
      <SystemData><DataList items={[{ label: t('studentUi.studentId'), value: student.id }, { label: t('studentUi.version'), value: student.recordVersion }]}/>
        {student.guardians.map(guardian => <DataList key={guardian.id} items={[{ label: guardian.displayName, value: guardian.id }, { label: t('studentUi.version'), value: guardian.recordVersion }]}/>)}
      </SystemData>
    </Page>);
}
function DetailMessage({ title, detail, href, action, onRetry }: {
    readonly icon: 'clock' | 'lock' | 'shield' | 'users' | 'x';
    readonly title: string;
    readonly detail: string;
    readonly href?: string;
    readonly action?: string;
    readonly onRetry?: () => void;
}) {
  useTranslation();
    return <Page><Card><Empty title={title} detail={detail} action={<>{href && action ? <Link href={href} className="ui-button ui-secondary">{action}</Link> : null}{onRetry ? <Button onClick={onRetry}>{i18n.t("studentUi.reload")}</Button> : null}</>}/></Card></Page>;
}
function GuardianSummary({ relationship, guardian, studentActive, canManageProfiles, canRequestDeletion, editing, onEdit, onCancel, onSaved, onDeletionRequested, onReload }: {
    readonly relationship?: CurrentGuardianRelationship;
    readonly guardian: StudentGuardianItem;
    readonly studentActive: boolean;
    readonly canManageProfiles: boolean;
    readonly canRequestDeletion: boolean;
    readonly editing: boolean;
    readonly onEdit: (trigger: HTMLButtonElement) => void;
    readonly onCancel: () => void;
    readonly onSaved: () => void;
    readonly onDeletionRequested: () => void;
    readonly onReload: () => void;
}) {
    const { t } = useTranslation();
    const flags = [
        guardian.isLegalGuardian && i18n.t("studentUi.detail.flag.legal"),
        guardian.isEmergencyContact && i18n.t("studentUi.detail.flag.emergency"),
        guardian.isBillingContact && i18n.t("studentUi.detail.flag.billing"),
        guardian.notificationConsent && i18n.t("studentUi.form.receivesNotifications"),
    ].filter(Boolean);
    const contact = [relationship?.guardian.email_hint, relationship?.guardian.phone_hint]
        .filter(Boolean)
        .join(' · ');
    const active = guardian.status === 'active';
    return <Card className="ui-inset" title={guardian.displayName} editing={editing} action={<div className="ui-actions">
    {studentActive && active && canRequestDeletion && <PendingDeletionRequestControl entityType="guardian" entityId={guardian.id} status={guardian.status} recordVersion={guardian.recordVersion} onRequested={onDeletionRequested} onReload={onReload}/>}
    {studentActive && active && canManageProfiles && <Button type="button" variant="text" onClick={event => onEdit(event.currentTarget)} disabled={editing}>{i18n.t("studentUi.detail.editGuardian")}</Button>}
  </div>}>
    <Tag tone={!active ? 'warning' : guardian.isPrimaryContact ? 'primary' : 'neutral'}>{active ? (guardian.isPrimaryContact ? i18n.t("studentUi.detail.primaryContact") : i18n.t("studentUi.detail.linkedGuardian")) : i18n.t("studentUi.status.pending_delete")}</Tag>
    {studentActive && active && editing ? <GuardianProfileEditor guardian={guardian} onCancel={onCancel} onSaved={onSaved} onReload={onReload}/> : <>
      <FilledData missingLabel={count => t('caseUi.missing', { count })} items={[{ label: i18n.t("studentUi.form.relationship"), value: relationshipLabel(guardian.relationshipType), filled: true }, { label: i18n.t("studentUi.detail.contact"), value: contact, filled: Boolean(contact) }, { label: i18n.t("studentUi.detail.arrangement"), value: flags.length ? flags.join(' · ') : i18n.t("studentUi.detail.generalContact"), filled: true }]}/>
    </>}
    {!active && <p className="ui-muted">{i18n.t("studentUi.detail.guardianPendingNotice")}</p>}
  </Card>;
}
function relationshipLabel(value: string): string {
    if (value === 'father')
        return i18n.t("studentUi.form.father");
    if (value === 'mother')
        return i18n.t("studentUi.form.mother");
    if (value === 'other_guardian')
        return i18n.t("studentUi.form.otherGuardian");
    return i18n.t("studentUi.detail.guardianFallback");
}
function formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? i18n.t("studentUi.detail.notProvided") : date.toLocaleDateString(i18n.language === 'en' ? 'en-GB' : 'zh-HK');
}
function hasCapability(capabilities: readonly unknown[], expected: string): boolean {
    return capabilities.some((capability) => String(capability) === expected);
}

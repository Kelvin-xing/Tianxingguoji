'use client';
import type { Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { FieldInput, Button, CopyText } from '@/components/ui/standard';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { ProfileUpdateIdempotencyAttempt, classifyProfileMaintenanceFailure, updateGuardianProfile, updateStudentProfile, validateGuardianProfileDraft, validateStudentProfileDraft, type GuardianProfileDraft, type ProfileValidation, type StudentDetail, type StudentGuardianItem, type StudentProfileDraft, } from '@/modules/crm/client';
type SubmitState = {
    readonly kind: 'idle' | 'saving' | 'success';
} | {
    readonly kind: 'validation' | 'stale' | 'conflict' | 'denied' | 'unauthenticated' | 'unavailable';
    readonly requestId: string | null;
};
interface EditorCallbacks {
    readonly onCancel: () => void;
    readonly onSaved: () => void;
    readonly onReload: () => void;
}
export function StudentProfileEditor({ student, onCancel, onSaved, onReload, }: {
    readonly student: StudentDetail;
} & EditorCallbacks) {
  useTranslation();
    const attempt = useRef(new ProfileUpdateIdempotencyAttempt('student'));
    const savingLock = useRef(false);
    const [draft, setDraft] = useState<StudentProfileDraft>({
        display_name: student.displayName,
        date_of_birth: student.dateOfBirth ?? '',
        gender: student.gender ?? '',
        contact_email: student.contactEmail ?? '',
        contact_phone: student.contactPhone ?? '',
        expected_record_version: student.recordVersion,
    });
    const [validation, setValidation] = useState<ProfileValidation>({});
    const [submitState, setSubmitState] = useState<SubmitState>({ kind: 'idle' });
    function change(field: keyof Omit<StudentProfileDraft, 'expected_record_version'>, value: string) {
        attempt.current.markBusinessFieldChanged();
        setDraft((current) => ({ ...current, [field]: value }));
        setValidation({});
        setSubmitState({ kind: 'idle' });
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (savingLock.current)
            return;
        const errors = validateStudentProfileDraft(draft);
        if (Object.keys(errors).length > 0) {
            setValidation(errors);
            setSubmitState({ kind: 'validation', requestId: null });
            return;
        }
        savingLock.current = true;
        setValidation({});
        setSubmitState({ kind: 'saving' });
        try {
            await updateStudentProfile(student.id, draft, attempt.current.keyForSubmission());
            attempt.current.complete();
            setSubmitState({ kind: 'success' });
            onSaved();
        }
        catch (error) {
            setSubmitState(profileFailureState(error));
        }
        finally {
            savingLock.current = false;
        }
    }
    return (<form className="mt-5 border-t pt-5 space-y-4" onSubmit={submit} noValidate aria-label={i18n.t("studentUi.profileEdit.editStudentLabel")}>
      <div><h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{i18n.t("studentUi.detail.editStudent")}</h4><p className="ui-muted">{i18n.t("studentUi.profileEdit.hint")}</p></div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ProfileField label={i18n.t("studentUi.form.studentName")} id="student-profile-display-name" required error={validation.displayName}>
          <FieldInput id="student-profile-display-name" value={draft.display_name} onChange={(event) => change('display_name', event.target.value)} required autoComplete="name" aria-invalid={Boolean(validation.displayName)}/>
        </ProfileField>
        <ProfileField label={i18n.t("studentUi.form.dateOfBirth")} id="student-profile-date-of-birth" error={validation.dateOfBirth}>
          <FieldInput id="student-profile-date-of-birth" type="date" value={draft.date_of_birth} onChange={(event) => change('date_of_birth', event.target.value)} aria-invalid={Boolean(validation.dateOfBirth)}/>
        </ProfileField>
        <ProfileField label={i18n.t("studentUi.form.studentEmail")} id="student-profile-email" error={validation.email}>
          <FieldInput id="student-profile-email" type="email" value={draft.contact_email} onChange={(event) => change('contact_email', event.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} aria-invalid={Boolean(validation.email)}/>
        </ProfileField>
        <ProfileField label={i18n.t("studentUi.form.studentPhone")} id="student-profile-phone" error={validation.phone}>
          <FieldInput id="student-profile-phone" type="tel" value={draft.contact_phone} onChange={(event) => change('contact_phone', event.target.value)} autoComplete="tel" aria-invalid={Boolean(validation.phone)}/>
        </ProfileField>
      </div>
      <ProfileFeedback state={submitState} onReload={onReload}/>
      <EditorActions pending={submitState.kind === 'saving' || submitState.kind === 'success'} saveLabel={i18n.t("studentUi.profileEdit.saveStudent")} onCancel={() => { attempt.current.complete(); onCancel(); }}/>
    </form>);
}
export function GuardianProfileEditor({ guardian, onCancel, onSaved, onReload, }: {
    readonly guardian: StudentGuardianItem;
} & EditorCallbacks) {
  useTranslation();
    const attempt = useRef(new ProfileUpdateIdempotencyAttempt('guardian'));
    const savingLock = useRef(false);
    const [draft, setDraft] = useState<GuardianProfileDraft>({
        display_name: guardian.displayName,
        email: guardian.email ?? '',
        phone: guardian.phone ?? '',
        date_of_birth: guardian.dateOfBirth ?? '',
        gender: guardian.gender ?? '',
        expected_record_version: guardian.recordVersion,
    });
    const [validation, setValidation] = useState<ProfileValidation>({});
    const [submitState, setSubmitState] = useState<SubmitState>({ kind: 'idle' });
    function change(field: keyof Omit<GuardianProfileDraft, 'expected_record_version'>, value: string) {
        attempt.current.markBusinessFieldChanged();
        setDraft((current) => ({ ...current, [field]: value }));
        setValidation({});
        setSubmitState({ kind: 'idle' });
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (savingLock.current)
            return;
        const errors = validateGuardianProfileDraft(draft);
        if (Object.keys(errors).length > 0) {
            setValidation(errors);
            setSubmitState({ kind: 'validation', requestId: null });
            return;
        }
        savingLock.current = true;
        setValidation({});
        setSubmitState({ kind: 'saving' });
        try {
            await updateGuardianProfile(guardian.id, draft, attempt.current.keyForSubmission());
            attempt.current.complete();
            setSubmitState({ kind: 'success' });
            onSaved();
        }
        catch (error) {
            setSubmitState(profileFailureState(error));
        }
        finally {
            savingLock.current = false;
        }
    }
    return (<form className="ui-stack" onSubmit={submit} noValidate aria-label={i18n.t("studentUi.profileEdit.editGuardianLabel")}>
      <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{i18n.t("studentUi.detail.editGuardian")}</h4>
      <div className="grid grid-cols-1 gap-3">
        <ProfileField label={i18n.t("studentUi.form.guardianName")} id="guardian-profile-name" required error={validation.displayName}>
          <FieldInput id="guardian-profile-name" value={draft.display_name} onChange={(event) => change('display_name', event.target.value)} required autoComplete="name" aria-invalid={Boolean(validation.displayName)}/>
        </ProfileField>
        <ProfileField label={i18n.t("studentUi.form.guardianEmail")} id="guardian-profile-email" error={validation.email}>
          <FieldInput id="guardian-profile-email" type="email" value={draft.email} onChange={(event) => change('email', event.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} aria-invalid={Boolean(validation.email ?? validation.contact)}/>
        </ProfileField>
        <ProfileField label={i18n.t("studentUi.form.guardianPhone")} id="guardian-profile-phone" error={validation.phone}>
          <FieldInput id="guardian-profile-phone" type="tel" value={draft.phone} onChange={(event) => change('phone', event.target.value)} autoComplete="tel" aria-invalid={Boolean(validation.phone ?? validation.contact)}/>
        </ProfileField>
      </div>
      {validation.contact ? <p role="alert" className="ui-muted text-red-700"><CopyText value={validation.contact} /></p> : null}
      <ProfileFeedback state={submitState} onReload={onReload}/>
      <EditorActions pending={submitState.kind === 'saving' || submitState.kind === 'success'} saveLabel={i18n.t("studentUi.profileEdit.saveGuardian")} onCancel={() => { attempt.current.complete(); onCancel(); }}/>
    </form>);
}
function ProfileField({ label, id, required, error, children }: {
    readonly label: string;
    readonly id: string;
    readonly required?: boolean;
    readonly error?: Copy;
    readonly children: ReactNode;
}) {
    const errorId = `${id}-error`;
    return <div className="ui-field"><label htmlFor={id}>{label}{required ? <span aria-hidden="true"> *</span> : null}</label>{children}{error ? <span id={errorId} role="alert" className="ui-muted font-normal text-red-700"><CopyText value={error} /></span> : null}</div>;
}
function EditorActions({ pending, saveLabel, onCancel }: {
    readonly pending: boolean;
    readonly saveLabel: string;
    readonly onCancel: () => void;
}) {
  useTranslation();
    return <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2"><Button type="button" variant="secondary" className="ui-fit justify-center" onClick={onCancel} disabled={pending}>{i18n.t("studentUi.form.cancel")}</Button><Button type="submit" variant="secondary" className="ui-fit justify-center min-w-36" disabled={pending} aria-busy={pending}><Icon name={pending ? 'clock' : 'check'} size={16}/><span aria-live="polite">{pending ? i18n.t("studentUi.form.saving") : saveLabel}</span></Button></div>;
}
function ProfileFeedback({ state, onReload }: {
    readonly state: SubmitState;
    readonly onReload: () => void;
}) {
  useTranslation();
    if (state.kind === 'idle' || state.kind === 'saving' || state.kind === 'success')
        return null;
    if (state.kind === 'stale')
        return <div className="ui-notice warning" role="alert"><Icon name="x" size={15}/><span>{i18n.t("studentUi.profileEdit.stale")}<Button type="button" variant="secondary" className="ui-fit mt-3" onClick={onReload}>{i18n.t("studentUi.reloadLatest")}</Button></span></div>;
    const message = state.kind === 'validation'
        ? i18n.t("studentUi.form.validation")
        : state.kind === 'conflict'
            ? i18n.t("studentUi.profileEdit.conflict")
            : state.kind === 'unauthenticated'
                ? i18n.t("studentUi.sessionExpiredRelogin")
                : state.kind === 'denied'
                    ? i18n.t("studentUi.profileEdit.forbidden")
                    : i18n.t("studentUi.profileEdit.unavailable");
    const requestId = 'requestId' in state ? state.requestId : null;
    return <div className="ui-notice warning" role="alert"><Icon name="x" size={15}/><span>{message}{requestId ? <small className="block mt-1">{i18n.t("studentUi.form.reference", { id: requestId })}</small> : null}</span></div>;
}
function profileFailureState(error: unknown): SubmitState {
    const failure = classifyProfileMaintenanceFailure(error);
    const requestId = safeRequestId(error);
    if (failure === 'stale')
        return { kind: 'stale', requestId };
    if (failure === 'validation')
        return { kind: 'validation', requestId };
    if (failure === 'conflict')
        return { kind: 'conflict', requestId };
    if (failure === 'forbidden' || failure === 'not_found')
        return { kind: 'denied', requestId };
    if (failure === 'unauthenticated')
        return { kind: 'unauthenticated', requestId };
    return { kind: 'unavailable', requestId };
}
function safeRequestId(error: unknown): string | null {
    if (typeof error !== 'object' || error === null || !('requestId' in error))
        return null;
    const requestId = error.requestId;
    return typeof requestId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(requestId) ? requestId : null;
}

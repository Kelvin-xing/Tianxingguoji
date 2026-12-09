'use client';
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { FieldInput, FieldSelect, Button, Card, CopyText } from '@/components/ui/standard';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { getWorkspaceAccessSnapshot } from '@/modules/access/client';
import { RELATIONSHIP_TYPES, StudentCreateIdempotencyAttempt, classifyStudentRequestFailure, createStudentWithPrimaryGuardian, precheckPotentialDuplicates, validateStudentCreateDraft, type PotentialDuplicateResult, type RelationshipType, type StudentCreateDraft, type StudentCreateValidation, } from '@/modules/crm/client';
type AccessState = 'loading' | 'allowed' | 'denied' | 'unauthenticated' | 'error';
type SubmitState = {
    readonly kind: 'idle' | 'submitting' | 'success';
} | {
    readonly kind: 'validation' | 'serverValidation' | 'lookupFailed' | 'conflict' | 'forbidden' | 'unavailable';
    readonly requestId: string | null;
    /** For 'validation': labels of the fields to correct, in form order. */
    readonly fields?: readonly string[];
};
const INITIAL_DRAFT: StudentCreateDraft = {
    student: {
        display_name: '',
        date_of_birth: '',
        gender: '',
        contact_email: '',
        contact_phone: '',
    },
    primary_guardian: {
        display_name: '',
        email: '',
        phone: '',
        date_of_birth: '',
        gender: '',
        relationship_type: 'father',
        relationship_description: '',
        is_legal_guardian: true,
        is_emergency_contact: false,
        is_billing_contact: false,
        notification_consent: false,
    },
};
export function StudentCreateForm() {
  useTranslation();
    const router = useRouter();
    const attempt = useRef(new StudentCreateIdempotencyAttempt());
    const submissionLocked = useRef(false);
    const [accessState, setAccessState] = useState<AccessState>('loading');
    const [draft, setDraft] = useState<StudentCreateDraft>(INITIAL_DRAFT);
    const [validation, setValidation] = useState<StudentCreateValidation>({});
    const [submitState, setSubmitState] = useState<SubmitState>({ kind: 'idle' });
    const [accessReloadToken, setAccessReloadToken] = useState(0);
    const [guardianLookup, setGuardianLookup] = useState<PotentialDuplicateResult | null>(null);
    const [guardianLookupState, setGuardianLookupState] = useState<'idle' | 'searching' | 'ready'>('idle');
    const [guardianLookupError, setGuardianLookupError] = useState<Copy | null>(null);
    const [newGuardianConfirmed, setNewGuardianConfirmed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        getWorkspaceAccessSnapshot(controller.signal)
            .then((access) => {
            setAccessState(access.capabilities.some((capability) => String(capability) === 'students.create') ? 'allowed' : 'denied');
        })
            .catch((error: unknown) => {
            if (controller.signal.aborted)
                return;
            const failure = classifyStudentRequestFailure(error);
            setAccessState(failure === 'unauthenticated' ? 'unauthenticated' : 'error');
        });
        return () => controller.abort();
    }, [accessReloadToken]);
    function changeStudent(field: keyof StudentCreateDraft['student'], value: string) {
        attempt.current.markBusinessFieldChanged();
        setDraft((current) => ({ ...current, student: { ...current.student, [field]: value } }));
        clearSubmissionFeedback();
    }
    function changeGuardian(field: keyof StudentCreateDraft['primary_guardian'], value: string | boolean) {
        attempt.current.markBusinessFieldChanged();
        setDraft((current) => ({
            ...current,
            primary_guardian: {
                ...current.primary_guardian,
                [field]: value,
                ...(field === 'existing_guardian_id' ? {} : { existing_guardian_id: undefined, warning_token: undefined }),
            },
        }));
        if (field !== 'existing_guardian_id') {
            setGuardianLookup(null);
            setGuardianLookupState('idle');
            setGuardianLookupError(null);
            setNewGuardianConfirmed(false);
        }
        clearSubmissionFeedback();
    }
    function clearSubmissionFeedback() {
        setValidation({});
        setSubmitState((current) => current.kind === 'submitting' ? current : { kind: 'idle' });
    }
    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submissionLocked.current || accessState !== 'allowed')
            return;
        const errors = validateStudentCreateDraft(draft);
        if (Object.keys(errors).length > 0) {
            setValidation(errors);
            setSubmitState({ kind: 'validation', requestId: null, fields: invalidFieldLabels(errors) });
            return;
        }
        const existingGuardianId = draft.primary_guardian.existing_guardian_id?.trim() ?? '';
        if (!existingGuardianId && guardianLookupState !== 'ready') {
            await lookupExistingGuardian();
            return;
        }
        if (!existingGuardianId && (guardianLookup?.warnings.length ?? 0) > 0 && !newGuardianConfirmed) {
            const selection = { guardianSelection: copy("studentUi.form.chooseGuardian") };
            setValidation(selection);
            setSubmitState({ kind: 'validation', requestId: null, fields: invalidFieldLabels(selection) });
            return;
        }
        submissionLocked.current = true;
        setValidation({});
        setSubmitState({ kind: 'submitting' });
        try {
            const result = await createStudentWithPrimaryGuardian(draft, attempt.current.keyForSubmission());
            attempt.current.complete();
            setSubmitState({ kind: 'success' });
            router.push(`/students/${result.student.id}`);
        }
        catch (error) {
            const failure = classifyStudentRequestFailure(error);
            const requestId = safeRequestId(error);
            if (failure === 'unauthenticated') {
                attempt.current.complete();
                setAccessState('unauthenticated');
            }
            else if (failure === 'forbidden') {
                attempt.current.complete();
                setAccessState('denied');
            }
            else if (failure === 'validation') {
                setSubmitState({ kind: 'serverValidation', requestId });
            }
            else if (failure === 'conflict') {
                setSubmitState({ kind: 'conflict', requestId });
            }
            else {
                setSubmitState({ kind: 'unavailable', requestId });
            }
        }
        finally {
            submissionLocked.current = false;
        }
    }
    async function lookupExistingGuardian(): Promise<void> {
        const guardian = draft.primary_guardian;
        if (!guardian.display_name.trim() && !guardian.email.trim() && !guardian.phone.trim()) {
            setGuardianLookupError(copy("studentUi.form.lookupNeedsInput"));
            const selection = { guardianSelection: copy("studentUi.form.lookupNeedsOne") };
            setValidation(selection);
            setSubmitState({ kind: 'validation', requestId: null, fields: invalidFieldLabels(selection) });
            return;
        }
        setGuardianLookupState('searching');
        setGuardianLookupError(null);
        setValidation({});
        try {
            const result = await precheckPotentialDuplicates({
                kind: 'guardian',
                name: guardian.display_name,
                email: guardian.email || null,
                phone: guardian.phone || null,
            });
            setGuardianLookup(result);
            setGuardianLookupState('ready');
            setNewGuardianConfirmed(result.warnings.length === 0);
            setDraft((current) => ({
                ...current,
                primary_guardian: {
                    ...current.primary_guardian,
                    existing_guardian_id: undefined,
                    warning_token: result.warnings.length === 0 ? null : undefined,
                },
            }));
            setSubmitState({ kind: 'idle' });
            setValidation({});
            if (result.warnings.length === 0)
                setGuardianLookupError(copy("studentUi.form.lookupNone"));
        }
        catch (error: unknown) {
            setGuardianLookupState('idle');
            const failure = classifyStudentRequestFailure(error);
            if (failure === 'unauthenticated')
                setAccessState('unauthenticated');
            else if (failure === 'forbidden')
                setAccessState('denied');
            else
                setGuardianLookupError(copy("studentUi.form.lookupFailed"));
            setSubmitState({ kind: 'lookupFailed', requestId: safeRequestId(error) });
        }
    }
    function chooseExistingGuardian(id: string) {
        attempt.current.markBusinessFieldChanged();
        setDraft((current) => ({
            ...current,
            primary_guardian: { ...current.primary_guardian, existing_guardian_id: id, warning_token: undefined },
        }));
        setNewGuardianConfirmed(false);
        setValidation({});
        setSubmitState({ kind: 'idle' });
    }
    function chooseNewGuardian() {
        attempt.current.markBusinessFieldChanged();
        setDraft((current) => ({
            ...current,
            primary_guardian: {
                ...current.primary_guardian,
                existing_guardian_id: undefined,
                warning_token: guardianLookup?.warning_token ?? null,
            },
        }));
        setNewGuardianConfirmed(true);
        setValidation({});
        setSubmitState({ kind: 'idle' });
    }
    if (accessState === 'loading')
        return <AccessMessage icon="clock" title={i18n.t("studentUi.form.checkingAccess")} detail={i18n.t("studentUi.wait")}/>;
    if (accessState === 'unauthenticated')
        return <AccessMessage icon="lock" title={i18n.t("studentUi.form.sessionExpired")} detail={i18n.t("studentUi.form.sessionExpiredDetail")} href="/login" action={i18n.t("studentUi.form.relogin")}/>;
    if (accessState === 'denied')
        return <AccessMessage icon="shield" title={i18n.t("studentUi.form.denied")} detail={i18n.t("studentUi.form.deniedDetail")} href="/students" action={i18n.t("studentUi.form.backToList")}/>;
    if (accessState === 'error')
        return <AccessMessage icon="x" title={i18n.t("studentUi.form.accessUnknown")} detail={i18n.t("studentUi.form.retryLater")} onRetry={() => { setAccessState('loading'); setAccessReloadToken((value) => value + 1); }}/>;
    const pending = submitState.kind === 'submitting' || submitState.kind === 'success';
    return (<form className="space-y-6" onSubmit={handleSubmit} noValidate>
      <Card className=" space-y-5">
        <div><p className="ui-muted">{i18n.t("studentUi.form.step1")}</p><h3 className="ui-card-title mt-1">{i18n.t("studentUi.form.studentSection")}</h3><p className="ui-muted">{i18n.t("studentUi.form.studentHint")}</p></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label={i18n.t("studentUi.form.studentName")} required error={validation.studentDisplayName} id="student-display-name">
            <FieldInput id="student-display-name" name="student_display_name" value={draft.student.display_name} onChange={(event) => changeStudent('display_name', event.target.value)} required autoComplete="off" aria-invalid={Boolean(validation.studentDisplayName)} aria-describedby={validation.studentDisplayName ? 'student-display-name-error' : undefined}/>
          </Field>
          <Field label={i18n.t("studentUi.form.dateOfBirth")} error={validation.studentDateOfBirth} id="student-date-of-birth">
            <FieldInput id="student-date-of-birth" name="student_date_of_birth" type="date" value={draft.student.date_of_birth} onChange={(event) => changeStudent('date_of_birth', event.target.value)} aria-invalid={Boolean(validation.studentDateOfBirth)} aria-describedby={validation.studentDateOfBirth ? 'student-date-of-birth-error' : undefined}/>
          </Field>
          <Field label={i18n.t("studentUi.form.studentEmail")} error={validation.studentEmail} id="student-contact-email">
            <FieldInput id="student-contact-email" name="student_contact_email" type="email" value={draft.student.contact_email} onChange={(event) => changeStudent('contact_email', event.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} aria-invalid={Boolean(validation.studentEmail)} aria-describedby={validation.studentEmail ? 'student-contact-email-error' : undefined}/>
          </Field>
          <Field label={i18n.t("studentUi.form.studentPhone")} error={validation.studentPhone} id="student-contact-phone">
            <FieldInput id="student-contact-phone" name="student_contact_phone" type="tel" value={draft.student.contact_phone} onChange={(event) => changeStudent('contact_phone', event.target.value)} autoComplete="tel"/>
          </Field>
        </div>
      </Card>

      <Card className=" space-y-5">
        <div><p className="ui-muted">{i18n.t("studentUi.form.step2")}</p><h3 className="ui-card-title mt-1">{i18n.t("studentUi.form.guardianSection")}</h3><p className="ui-muted">{i18n.t("studentUi.form.guardianHint")}</p></div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Field label={i18n.t("studentUi.form.guardianName")} required error={validation.guardianDisplayName} id="guardian-display-name">
            <FieldInput id="guardian-display-name" name="guardian_display_name" value={draft.primary_guardian.display_name} onChange={(event) => changeGuardian('display_name', event.target.value)} required autoComplete="name" aria-invalid={Boolean(validation.guardianDisplayName)} aria-describedby={validation.guardianDisplayName ? 'guardian-display-name-error' : undefined}/>
          </Field>
          <Field label={i18n.t("studentUi.form.relationship")} required id="guardian-relationship-type">
            <FieldSelect id="guardian-relationship-type" name="relationship_type" value={draft.primary_guardian.relationship_type} onChange={(event) => changeGuardian('relationship_type', event.target.value as RelationshipType)} required>
              {RELATIONSHIP_TYPES.map((type) => <option key={type} value={type}>{i18n.t(`guardianRelationshipType.${type}`)}</option>)}
            </FieldSelect>
          </Field>
          {draft.primary_guardian.relationship_type === 'other' ? <Field label={i18n.t("studentUi.form.relationshipDescription")} required error={validation.relationshipDescription} id="guardian-relationship-description">
            <FieldInput id="guardian-relationship-description" name="relationship_description" value={draft.primary_guardian.relationship_description} onChange={(event) => changeGuardian('relationship_description', event.target.value)} required maxLength={200} aria-invalid={Boolean(validation.relationshipDescription)} aria-describedby={validation.relationshipDescription ? 'guardian-relationship-description-error' : undefined}/>
          </Field> : null}
          <Field label={i18n.t("studentUi.form.guardianEmail")} error={validation.guardianEmail} id="guardian-email">
            <FieldInput id="guardian-email" name="guardian_email" type="email" value={draft.primary_guardian.email} onChange={(event) => changeGuardian('email', event.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} aria-invalid={Boolean(validation.guardianEmail ?? validation.guardianContact)} aria-describedby={[validation.guardianEmail && 'guardian-email-error', validation.guardianContact && 'guardian-contact-error'].filter(Boolean).join(' ') || undefined}/>
          </Field>
          <Field label={i18n.t("studentUi.form.guardianPhone")} error={validation.guardianPhone} id="guardian-phone">
            <FieldInput id="guardian-phone" name="guardian_phone" type="tel" value={draft.primary_guardian.phone} onChange={(event) => changeGuardian('phone', event.target.value)} autoComplete="tel" aria-invalid={Boolean(validation.guardianContact)} aria-describedby={validation.guardianContact ? 'guardian-contact-error' : undefined}/>
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" className="ui-fit" onClick={() => void lookupExistingGuardian()} disabled={guardianLookupState === 'searching' || pending}>
            <Icon name={guardianLookupState === 'searching' ? 'clock' : 'search'} size={15}/>
            {guardianLookupState === 'searching' ? i18n.t("studentUi.form.lookingUp") : i18n.t("studentUi.form.lookup")}
          </Button>
          {draft.primary_guardian.existing_guardian_id ? <span className="ui-muted" style={{ color: 'var(--text-secondary)' }}>{i18n.t("studentUi.form.existingChosen")}</span> : null}
        </div>
        {guardianLookupError ? <p className="ui-muted" role="status" style={{ color: 'var(--text-secondary)' }}><CopyText value={guardianLookupError} /></p> : null}
        {guardianLookup && guardianLookup.warnings.length > 0 && !draft.primary_guardian.existing_guardian_id ? (<div className="ui-notice" role="alert">
            <Icon name="users" size={15}/>
            <div className="space-y-2 w-full">
              <strong>{i18n.t("studentUi.form.possibleMatches")}</strong>
              <p className="ui-muted">{i18n.t("studentUi.form.possibleMatchesHint")}</p>
              <div className="space-y-2">
                {guardianLookup.warnings.map((candidate) => (<label className="ui-inset" key={candidate.id}>
                    <FieldInput type="radio" name="existing-guardian" value={candidate.id} onChange={() => chooseExistingGuardian(candidate.id)}/>
                    <span className="min-w-0"><strong>{candidate.display_name_hint ?? i18n.t("studentUi.form.existingGuardian")}</strong><small>{[candidate.email_hint, candidate.phone_hint].filter(Boolean).join(' · ') || i18n.t("studentUi.form.noContact")} · {i18n.t("studentUi.form.matched", { fields: candidate.matching_fields.map(matchingFieldLabel).join(i18n.t("studentUi.form.listSeparator")) })}</small></span>
                  </label>))}
              </div>
              <Button type="button" variant="secondary" className="ui-fit" onClick={chooseNewGuardian}>{i18n.t("studentUi.form.createAnyway")}</Button>
            </div>
          </div>) : null}
        {validation.guardianContact ? <p id="guardian-contact-error" role="alert" className="ui-muted text-red-700"><CopyText value={validation.guardianContact} /></p> : null}
        {validation.guardianSelection ? <p id="guardian-selection-error" role="alert" className="ui-muted text-red-700"><CopyText value={validation.guardianSelection} /></p> : null}
        <label className="flex items-start gap-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
          <FieldInput type="checkbox" name="is_legal_guardian" checked={draft.primary_guardian.is_legal_guardian} onChange={(event) => changeGuardian('is_legal_guardian', event.target.checked)} className="mt-1"/>
          <span><strong className="block" style={{ color: 'var(--text-primary)' }}>{i18n.t("studentUi.form.legalGuardian")}</strong><span className="ui-muted">{i18n.t("studentUi.form.legalGuardianHint")}</span></span>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex items-center gap-2 text-sm"><FieldInput type="checkbox" checked={draft.primary_guardian.is_emergency_contact} onChange={(event) => changeGuardian('is_emergency_contact', event.target.checked)}/>{i18n.t("studentUi.form.emergencyContact")}</label>
          <label className="flex items-center gap-2 text-sm"><FieldInput type="checkbox" checked={draft.primary_guardian.is_billing_contact} onChange={(event) => changeGuardian('is_billing_contact', event.target.checked)}/>{i18n.t("studentUi.form.billingContact")}</label>
          <label className="flex items-center gap-2 text-sm"><FieldInput type="checkbox" checked={draft.primary_guardian.notification_consent} onChange={(event) => changeGuardian('notification_consent', event.target.checked)}/>{i18n.t("studentUi.form.receivesNotifications")}</label>
        </div>
      </Card>

      <SubmitFeedback state={submitState}/>

      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2">
        <Link href="/students" className="ui-button ui-secondary justify-center" onClick={() => attempt.current.complete()}>{i18n.t("studentUi.form.cancel")}</Link>
        <Button type="submit" variant="primary" className="ui-fit justify-center min-w-32" disabled={pending} aria-busy={pending}>
          <Icon name={pending ? 'clock' : 'check'} size={16}/>
          <span aria-live="polite">{submitState.kind === 'success' ? i18n.t("studentUi.form.opening") : submitState.kind === 'submitting' ? i18n.t("studentUi.form.saving") : i18n.t("studentUi.create")}</span>
        </Button>
      </div>
    </form>);
}
function Field({ label, required, error, id, children }: {
    readonly label: string;
    readonly required?: boolean;
    readonly error?: Copy;
    readonly id: string;
    readonly children: React.ReactNode;
}) {
    const errorId = `${id}-error`;
    return <div className="ui-field"><label htmlFor={id}>{label}{required ? <span aria-hidden="true"> *</span> : null}</label>{children}{error ? <span id={errorId} role="alert" className="ui-muted font-normal text-red-700"><CopyText value={error} /></span> : null}</div>;
}
/** Field labels for the banner, so the person sees what to fix without hunting for red text. */
const VALIDATION_FIELD_LABELS: ReadonlyArray<readonly [keyof StudentCreateValidation, string]> = [
    ['studentDisplayName', 'studentUi.form.studentName'],
    ['studentDateOfBirth', 'studentUi.form.dateOfBirth'],
    ['studentEmail', 'studentUi.form.studentEmail'],
    ['studentPhone', 'studentUi.form.studentPhone'],
    ['guardianDisplayName', 'studentUi.form.guardianName'],
    ['relationshipDescription', 'studentUi.form.relationshipDescription'],
    ['guardianEmail', 'studentUi.form.guardianEmail'],
    ['guardianPhone', 'studentUi.form.guardianPhone'],
    ['guardianContact', 'studentUi.form.guardianContactField'],
    ['guardianSelection', 'studentUi.form.guardianSelectionField'],
];
function invalidFieldLabels(errors: StudentCreateValidation): readonly string[] {
    return VALIDATION_FIELD_LABELS.filter(([key]) => errors[key]).map(([, label]) => i18n.t(label));
}
function matchingFieldLabel(field: string): string {
    if (field === 'display_name')
        return i18n.t("studentUi.form.field.name");
    if (field === 'email' || field === 'contact_email')
        return i18n.t("studentUi.form.field.email");
    if (field === 'phone' || field === 'contact_phone')
        return i18n.t("studentUi.form.field.phone");
    if (field === 'date_of_birth')
        return i18n.t("studentUi.form.dateOfBirth");
    return i18n.t("studentUi.form.field.contact");
}
function SubmitFeedback({ state }: {
    readonly state: SubmitState;
}) {
  useTranslation();
    if (state.kind === 'idle' || state.kind === 'submitting')
        return null;
    if (state.kind === 'success')
        return <div className="ui-notice" role="status"><Icon name="check-circle" size={15}/><span>{i18n.t("studentUi.form.created")}</span></div>;
    const message = state.kind === 'validation'
        ? (state.fields?.length ? i18n.t("studentUi.form.validationFields", { fields: state.fields.join(i18n.t("studentUi.form.listSeparator")) }) : i18n.t("studentUi.form.validation"))
        : state.kind === 'serverValidation'
        ? i18n.t("studentUi.form.serverValidation")
        : state.kind === 'lookupFailed'
        ? i18n.t("studentUi.form.lookupFailed")
        : state.kind === 'conflict'
            ? i18n.t("studentUi.form.conflict")
            : state.kind === 'forbidden'
                ? i18n.t("studentUi.form.forbidden")
                : i18n.t("studentUi.form.unavailable");
    const requestId = 'requestId' in state ? state.requestId : null;
    return <div className="ui-notice warning" role="alert"><Icon name="x" size={15}/><span>{message}{requestId ? <small className="block mt-1">{i18n.t("studentUi.form.reference", { id: requestId })}</small> : null}</span></div>;
}
function AccessMessage({ icon, title, detail, href, action, onRetry }: {
    readonly icon: 'clock' | 'lock' | 'shield' | 'x';
    readonly title: string;
    readonly detail: string;
    readonly href?: string;
    readonly action?: string;
    readonly onRetry?: () => void;
}) {
  useTranslation();
    return <Card className=""><div className="ui-empty"><Icon name={icon} size={20}/><strong>{title}</strong><span>{detail}</span>{href && action ? <Link href={href} className="ui-button ui-primary mt-3">{action}</Link> : null}{onRetry ? <Button type="button" variant="secondary" className="ui-fit mt-3" onClick={onRetry}>{i18n.t("studentUi.reload")}</Button> : null}</div></Card>;
}
function safeRequestId(error: unknown): string | null {
    if (typeof error !== 'object' || error === null || !('requestId' in error))
        return null;
    const requestId = error.requestId;
    return typeof requestId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(requestId) ? requestId : null;
}

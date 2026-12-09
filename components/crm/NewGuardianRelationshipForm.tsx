'use client';
import { isValidEmail, isValidPhone } from "@/modules/shared/client";
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { FieldInput, FieldSelect, Button, Card, CopyText } from '@/components/ui/standard';
import { useRef, useState, type FormEvent } from 'react';
import { createAndAttachGuardian, precheckPotentialDuplicates, classifyGuardianRelationshipFailure, RELATIONSHIP_TYPES, type CrmGender, type RelationshipType, type PotentialDuplicateResult, type NewGuardianRelationshipDraft } from '@/modules/crm/client';
const empty = { name: '', email: '', phone: '', birth: '', gender: '' as CrmGender | '', type: 'parent' as RelationshipType, description: '', legal: false, emergency: false, billing: false, consent: false };
export function NewGuardianRelationshipForm({ studentId, busy, relationshipLabels, onBusy, onCreated, onDenied }: {
    studentId: string;
    busy: boolean;
    relationshipLabels: Record<RelationshipType, string>;
    onBusy: (busy: boolean) => void;
    onCreated: () => Promise<void>;
    onDenied: (error: unknown) => void;
}) {
  useTranslation();
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(empty);
    const [warning, setWarning] = useState<PotentialDuplicateResult | null>(null);
    const [confirmed, setConfirmed] = useState(false);
    const [message, setMessage] = useState<Copy | null>(null);
    const [errors, setErrors] = useState<FieldErrors>({});
    const lock = useRef(false);
    const attempt = useRef<{
        fingerprint: string;
        key: string;
        payload: NewGuardianRelationshipDraft;
    } | null>(null);
    function change<K extends keyof typeof empty>(field: K, value: typeof empty[K]) {
        setDraft(current => ({ ...current, [field]: value }));
        setWarning(null);
        setConfirmed(false);
        setMessage(null);
        setErrors({});
        attempt.current = null;
    }
    async function submit(event: FormEvent) {
        event.preventDefault();
        if (lock.current || busy)
            return;
        const found = validateNewGuardian(draft);
        setErrors(found);
        if (Object.keys(found).length > 0) {
            setMessage(copy("studentUi.newGuardian.validation"));
            return;
        }
        lock.current = true;
        onBusy(true);
        setMessage(null);
        try {
            const fingerprint = JSON.stringify(draft);
            if (attempt.current?.fingerprint !== fingerprint) {
                let check = warning;
                if (!check || !confirmed)
                    check = await precheckPotentialDuplicates({ kind: 'guardian', name: draft.name, email: draft.email || null, phone: draft.phone || null });
                if (check.warnings.length > 0 && (!confirmed || warning?.warning_token !== check.warning_token)) {
                    setWarning(check);
                    setConfirmed(false);
                    return;
                }
                const payload: NewGuardianRelationshipDraft = { guardian: { display_name: draft.name.trim(), email: draft.email.trim() || null, phone: draft.phone.trim() || null, date_of_birth: draft.birth || null, gender: draft.gender || null, warning_token: check.warning_token },
                    relationship_type: draft.type, relationship_description: draft.type === 'other' ? draft.description.trim() : null, is_legal_guardian: draft.legal, is_emergency_contact: draft.emergency, is_billing_contact: draft.billing, notification_consent: draft.consent };
                attempt.current = { fingerprint, key: `new-guardian-${crypto.randomUUID()}`, payload };
            }
            await createAndAttachGuardian(studentId, attempt.current.payload, attempt.current.key);
            attempt.current = null;
            setDraft(empty);
            setWarning(null);
            setConfirmed(false);
            await onCreated();
        }
        catch (error) {
            const kind = classifyGuardianRelationshipFailure(error);
            if (['forbidden', 'not_found', 'unauthenticated'].includes(kind)) {
                onDenied(error);
                return;
            }
            if (kind === 'conflict') {
                attempt.current = null;
                setWarning(null);
                setConfirmed(false);
                setMessage(copy("studentUi.newGuardian.stale"));
            }
            else
                setMessage(kind === 'validation' ? copy("studentUi.newGuardian.invalid") : copy("studentUi.newGuardian.unavailable"));
        }
        finally {
            lock.current = false;
            onBusy(false);
        }
    }
    return <Card editing={editing} title={i18n.t("studentUi.newGuardian.title")} action={<Button type="button" variant="text" disabled={busy} onClick={() => setEditing(value => !value)}>{i18n.t("studentUi.newGuardian.title")}</Button>}><p className="ui-muted">{i18n.t("studentUi.newGuardian.hint")}</p>
    {editing && <form className="mt-4" onSubmit={submit} noValidate><fieldset disabled={busy} className="grid gap-3">
      <label className="ui-field">{i18n.t("studentUi.newGuardian.name")}<FieldInput required maxLength={200} value={draft.name} onChange={e => change('name', e.target.value)} aria-invalid={Boolean(errors.name)}/><FieldError text={errors.name}/></label>
      <label className="ui-field">{i18n.t("studentUi.newGuardian.email")}<FieldInput type="email" maxLength={254} value={draft.email} onChange={e => change('email', e.target.value)} autoCapitalize="none" spellCheck={false} aria-invalid={Boolean(errors.email ?? errors.contact)}/><FieldError text={errors.email ?? errors.contact}/></label>
      <label className="ui-field">{i18n.t("studentUi.newGuardian.phone")}<FieldInput type="tel" maxLength={40} value={draft.phone} onChange={e => change('phone', e.target.value)} aria-invalid={Boolean(errors.phone)}/><FieldError text={errors.phone}/></label>
      <label className="ui-field">{i18n.t("studentUi.newGuardian.dateOfBirth")}<FieldInput type="date" value={draft.birth} onChange={e => change('birth', e.target.value)}/></label>
      <label className="ui-field">{i18n.t("studentUi.newGuardian.gender")}<FieldSelect aria-label={i18n.t("studentUi.newGuardian.gender")} value={draft.gender} onChange={e => change('gender', e.target.value as CrmGender | '')}><option value="">{i18n.t("studentUi.newGuardian.genderUnknown")}</option><option value="male">{i18n.t("studentUi.newGuardian.male")}</option><option value="female">{i18n.t("studentUi.newGuardian.female")}</option><option value="other">{i18n.t("studentUi.newGuardian.otherGender")}</option><option value="not_disclosed">{i18n.t("studentUi.newGuardian.notDisclosed")}</option></FieldSelect></label>
      <label className="ui-field">{i18n.t("studentUi.newGuardian.relationshipType")}<FieldSelect aria-label={i18n.t("studentUi.newGuardian.relationshipType")} value={draft.type} onChange={e => change('type', e.target.value as RelationshipType)}>{RELATIONSHIP_TYPES.map(type => <option key={type} value={type}>{relationshipLabels[type]}</option>)}</FieldSelect></label>
      {draft.type === 'other' ? <label className="ui-field">{i18n.t("studentUi.newGuardian.relationshipDescription")}<FieldInput required maxLength={200} value={draft.description} onChange={e => change('description', e.target.value)} aria-invalid={Boolean(errors.description)}/><FieldError text={errors.description}/></label> : null}
      <label><FieldInput type="checkbox" checked={draft.legal} onChange={e => change('legal', e.target.checked)}/> {i18n.t("studentUi.newGuardian.legal")}</label>
      <label><FieldInput type="checkbox" checked={draft.emergency} onChange={e => change('emergency', e.target.checked)}/> {i18n.t("studentUi.newGuardian.emergency")}</label>
      <label><FieldInput type="checkbox" checked={draft.billing} onChange={e => change('billing', e.target.checked)}/> {i18n.t("studentUi.newGuardian.billing")}</label>
      <label><FieldInput type="checkbox" checked={draft.consent} onChange={e => change('consent', e.target.checked)}/> {i18n.t("studentUi.newGuardian.consent")}</label>
      {warning?.warnings.length ? <div className="ui-notice flex-col" role="alert"><strong>{i18n.t("studentUi.newGuardian.duplicateTitle")}</strong><ul>{warning.warnings.map(row => <li key={row.id}>{[row.display_name_hint, row.email_hint, row.phone_hint].filter(Boolean).join(' · ')}</li>)}</ul><p>{i18n.t("studentUi.newGuardian.duplicateHint")}</p><label><FieldInput type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/> {i18n.t("studentUi.newGuardian.duplicateOverride")}</label></div> : null}
      {message ? <p role="alert"><CopyText value={message} /></p> : null}
      <Button type="submit" variant="secondary" className="ui-fit" disabled={busy || Boolean(warning?.warnings.length && !confirmed)}>{busy ? i18n.t("studentUi.newGuardian.processing") : i18n.t("studentUi.newGuardian.submit")}</Button>
    </fieldset></form>}
  </Card>;
}
type FieldErrors = Partial<Record<'name' | 'email' | 'phone' | 'contact' | 'description', string>>;
function validateNewGuardian(draft: typeof empty): FieldErrors {
    const errors: FieldErrors = {};
    if (!draft.name.trim())
        errors.name = i18n.t("studentUi.validation.guardianName");
    if (draft.email.trim() && !isValidEmail(draft.email))
        errors.email = i18n.t("studentUi.validation.guardianEmail");
    if (draft.phone.trim() && !isValidPhone(draft.phone))
        errors.phone = i18n.t("studentUi.validation.guardianPhone");
    if (!draft.email.trim() && !draft.phone.trim())
        errors.contact = i18n.t("studentUi.validation.guardianContact");
    if (draft.type === 'other' && !draft.description.trim())
        errors.description = i18n.t("studentUi.validation.relationshipDescription");
    return errors;
}
function FieldError({ text }: { readonly text?: string }) {
    return text ? <span role="alert" className="ui-muted font-normal text-red-700">{text}</span> : null;
}

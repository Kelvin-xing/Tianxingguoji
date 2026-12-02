'use client';
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { Confirm, FieldInput, Button } from '@/components/ui/standard';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@/components/workspace/Icon';
import { ApiClientError } from '@/lib/api/client';
import { PendingDeletionIdempotencyAttempt, classifyPendingDeletionFailure, pendingDeletionFingerprint, requestPendingDeletion, type DeletionEntityType, type StudentStatus, } from '@/modules/crm/client';
type CommandState = 'idle' | 'confirming' | 'submitting' | 'validation' | 'stale' | 'conflict' | 'denied' | 'unauthenticated' | 'unavailable';
export function PendingDeletionRequestControl({ entityType, entityId, status, recordVersion, onRequested, onReload, }: {
    readonly entityType: DeletionEntityType;
    readonly entityId: string;
    readonly status: StudentStatus;
    readonly recordVersion: number;
    readonly onRequested: () => void | Promise<void>;
    readonly onReload: () => void;
}) {
  useTranslation();
    const form = useRef<HTMLFormElement>(null);
    const attempt = useRef(new PendingDeletionIdempotencyAttempt());
    const submissionLock = useRef(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const confirmation = useRef<HTMLInputElement>(null);
    const [commandState, setCommandState] = useState<CommandState>('idle');
    const [confirmed, setConfirmed] = useState(false);
    const [requestId, setRequestId] = useState<string | null>(null);
    useEffect(() => {
        if (commandState === 'confirming')
            confirmation.current?.focus();
    }, [commandState]);
    if (status === 'pending_delete') {
        return <div className="ui-notice" role="status"><Icon name="lock" size={15}/><span>{i18n.t("studentUi.deletion.pendingNotice")}</span></div>;
    }
    function begin() {
        setConfirmed(false);
        setRequestId(null);
        setCommandState('confirming');
    }
    function cancel() {
        setConfirmed(false);
        setRequestId(null);
        setCommandState('idle');
        queueMicrotask(() => trigger.current?.focus());
    }
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submissionLock.current)
            return;
        if (!confirmed) {
            setCommandState('validation');
            return;
        }
        submissionLock.current = true;
        setCommandState('submitting');
        setRequestId(null);
        try {
            const fingerprint = pendingDeletionFingerprint(entityType, entityId, recordVersion);
            await requestPendingDeletion(entityType, entityId, recordVersion, attempt.current.keyFor(fingerprint));
            attempt.current.complete();
            await onRequested();
        }
        catch (error) {
            const failure = classifyPendingDeletionFailure(error);
            setRequestId(error instanceof ApiClientError ? error.requestId : null);
            setCommandState(failure === 'not_found' || failure === 'forbidden' ? 'denied' : failure);
        }
        finally {
            submissionLock.current = false;
        }
    }
    if (commandState === 'idle') {
        return <Button ref={trigger} type="button" variant="text" className="ui-fit" onClick={begin}><Icon name="lock" size={15}/>{i18n.t("studentUi.deletion.request")}</Button>;
    }
    const pending = commandState === 'submitting';
    return (<Confirm title={i18n.t("studentUi.deletion.confirmTitle")} onCancel={cancel} cancelDisabled={pending} onConfirm={() => form.current?.requestSubmit()} confirmDisabled={pending} confirmLabel={pending ? i18n.t("studentUi.deletion.submitting") : i18n.t("studentUi.deletion.confirm")}>
    <form ref={form} className="w-full basis-full mt-4 border-t pt-4 space-y-4" style={{ borderColor: 'var(--border-subtle)' }} onSubmit={submit}>
      <div>

        <p className="ui-muted">{i18n.t("studentUi.deletion.hint")}</p>
      </div>
      <label className="flex items-start gap-3 text-sm" style={{ color: 'var(--text-secondary)' }}>
        <FieldInput ref={confirmation} type="checkbox" checked={confirmed} onChange={(event) => { setConfirmed(event.target.checked); setCommandState('confirming'); }} disabled={pending} className="mt-1"/>
        <span>{i18n.t("studentUi.deletion.checkbox")}</span>
      </label>
      <CommandFeedback state={commandState} requestId={requestId} onReload={onReload}/>
    </form>
    </Confirm>);
}
function CommandFeedback({ state, requestId, onReload }: {
    readonly state: CommandState;
    readonly requestId: string | null;
    readonly onReload: () => void;
}) {
  useTranslation();
    if (state === 'idle' || state === 'confirming' || state === 'submitting')
        return null;
    const message = state === 'validation'
        ? i18n.t("studentUi.deletion.needConfirm")
        : state === 'stale'
            ? i18n.t("studentUi.deletion.stale")
            : state === 'conflict'
                ? i18n.t("studentUi.deletion.conflict")
                : state === 'unauthenticated'
                    ? i18n.t("studentUi.sessionExpiredRelogin")
                    : state === 'denied'
                        ? i18n.t("studentUi.deletion.forbidden")
                        : i18n.t("studentUi.deletion.unavailable");
    return <div className="ui-notice warning" role="alert"><Icon name="x" size={15}/><span>{message}{requestId ? <small className="block mt-1">{i18n.t("studentUi.form.reference", { id: requestId })}</small> : null}{state === 'stale' || state === 'conflict' ? <Button type="button" variant="secondary" className="ui-fit mt-3" onClick={onReload}>{i18n.t("studentUi.reloadLatest")}</Button> : null}</span></div>;
}

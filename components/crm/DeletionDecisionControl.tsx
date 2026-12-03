'use client';
import { copy, type Copy } from "@/components/ui/copy";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { Confirm, FieldInput, Button, CopyText } from '@/components/ui/standard';
import { useRef, useState } from 'react';
import { decidePendingDeletion, classifyPendingDeletionFailure, type PendingDeletionSummary } from '@/modules/crm/client';
export function DeletionDecisionControl({ item, busy, onBusy, onCompleted, onDenied, onReload, onReviewing }: {
    item: PendingDeletionSummary;
    busy: boolean;
    onBusy: (value: boolean) => void;
    onReviewing: (value: boolean) => void;
    onCompleted: () => void;
    onDenied: (unauthenticated: boolean) => void;
    onReload: () => void;
}) {
  useTranslation();
    const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
    const [confirmed, setConfirmed] = useState(false);
    const [message, setMessage] = useState<Copy | null>(null);
    const [uncertain, setUncertain] = useState(false);
    const [needsReload, setNeedsReload] = useState(false);
    const lock = useRef(false);
    const attempt = useRef<string | null>(null);
    function choose(value: 'approve' | 'reject' | null) {
        onReviewing(value !== null);
        setDecision(value);
        setConfirmed(false);
        setMessage(null);
        setNeedsReload(false);
        attempt.current = null;
    }
    async function submit() {
        if (lock.current || busy || !confirmed || !decision || needsReload)
            return;
        lock.current = true;
        onBusy(true);
        setMessage(null);
        try {
            attempt.current ??= `deletion-decision-${crypto.randomUUID()}`;
            await decidePendingDeletion(item, decision, attempt.current);
            onCompleted();
        }
        catch (error) {
            const failure = classifyPendingDeletionFailure(error);
            if (failure === 'forbidden' || failure === 'unauthenticated') {
                onDenied(failure === 'unauthenticated');
                return;
            }
            if (failure === 'stale' || failure === 'conflict' || failure === 'not_found') {
                setUncertain(false);
                setNeedsReload(true);
                setMessage(copy("deletionUi.decision.stale"));
            }
            else if (failure === 'validation') {
                setUncertain(false);
                setMessage(copy("deletionUi.decision.validation"));
            }
            else {
                setUncertain(true);
                setMessage(copy("deletionUi.decision.unavailable"));
            }
        }
        finally {
            lock.current = false;
            onBusy(false);
        }
    }
    return <div className="space-y-3">
    {!decision ? <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" className="ui-fit" disabled={busy} onClick={() => choose('approve')}>{i18n.t("deletionUi.decision.approve")}</Button><Button type="button" variant="secondary" className="ui-fit" disabled={busy} onClick={() => choose('reject')}>{i18n.t("deletionUi.decision.reject")}</Button></div> :
            <Confirm title={i18n.t("deletionUi.decision.title", { name: item.display_label })} onCancel={() => choose(null)} cancelDisabled={busy || uncertain || needsReload} onConfirm={() => void submit()} confirmDisabled={busy || !confirmed || needsReload} confirmLabel={busy ? i18n.t("deletionUi.decision.processing") : uncertain ? i18n.t("deletionUi.decision.retry") : decision === 'approve' ? i18n.t("deletionUi.decision.confirmApprove") : i18n.t("deletionUi.decision.confirmReject")}>
        <p>{decision === 'approve' ? i18n.t("deletionUi.decision.approveHint") : i18n.t("deletionUi.decision.rejectHint")}</p>
        <label className="flex items-start gap-2"><FieldInput type="checkbox" checked={confirmed} disabled={busy || uncertain || needsReload} onChange={event => setConfirmed(event.target.checked)}/><span>{i18n.t("deletionUi.decision.checked")}{decision === 'approve' ? i18n.t("deletionUi.decision.approve") : i18n.t("deletionUi.decision.reject")}。</span></label>
        {message ? <p role="alert"><CopyText value={message} /></p> : null}
        <div className="flex flex-wrap gap-2">
          {needsReload && <Button type="button" variant="secondary" disabled={busy} onClick={onReload}>{i18n.t("deletionUi.decision.reloadList")}</Button>}
        </div>
      </Confirm>}
  </div>;
}

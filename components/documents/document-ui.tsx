import i18n from "i18next";
import Link from "next/link";

import { Icon } from "@/components/workspace/Icon";
import type { ReactNode } from "react";

import type {
  DocumentClassification,
  DocumentLifecycleState,
  DocumentListItem,
  DocumentVersionState,
} from "@/modules/documents/client";

export function DocumentList({
  documents,
  renderActions,
}: {
  readonly documents: readonly DocumentListItem[];
  readonly renderActions?: (document: DocumentListItem) => ReactNode;
}) {
  return (
    <ul className="divide-y" style={{ borderColor: "var(--border-subtle)" }}>
      {documents.map((document) => <DocumentListRow document={document} key={document.id}>{renderActions?.(document)}</DocumentListRow>)}
    </ul>
  );
}

export function DocumentListRow({ document, children }: { readonly document: DocumentListItem; readonly children?: ReactNode }) {
  return (
    <li className="py-4 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 min-w-0">
        <div className="min-w-0 space-y-2">
          <div className="flex items-start gap-2 min-w-0">
            <span className="work-icon blue shrink-0"><Icon name="file-text" size={15} /></span>
            <div className="min-w-0">
              <p className="table-primary break-words">{document.display_name}</p>
              <Link href={`/cases/${document.case_id}#documents`} className="quiet-link text-xs break-words">
                {i18n.t("docUi.case", { number: document.case_number })}
              </Link>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: "var(--text-muted)" }}>
            <span>{classificationLabel(document.classification)}</span>
            <span>{lifecycleLabel(document.lifecycle_state)}</span>
            <time dateTime={document.updated_at}>{i18n.t("docUi.updatedAt", { date: formatDocumentDate(document.updated_at) })}</time>
          </div>
        </div>
        <DocumentVersionPill state={document.latest_version_state} />
      </div>
      {children}
    </li>
  );
}

export function DocumentVersionPill({ state }: { readonly state: DocumentVersionState | null }) {
  const tone = state === "available" ? "status-success"
    : state === null || state === "pending_upload" || state === "pending_delete" || state === "rejected" || state === "scan_failed" || state === "abandoned" || state === "deleted" ? "status-warning"
      : "";
  return <span className={`status-pill shrink-0 ${tone}`}>{versionStateLabel(state)}</span>;
}

export function DocumentPageState({
  title,
  detail,
  login,
  onRetry,
}: {
  readonly title: string;
  readonly detail: string;
  readonly login?: boolean;
  readonly onRetry?: () => void;
}) {
  return (
    <div className="empty-state">
      <Icon name={onRetry ? "x" : "file-text"} size={20} />
      <strong>{title}</strong>
      <span>{detail}</span>
      {login ? <Link href="/login" className="primary-button mt-3">{i18n.t("docUi.relogin")}</Link> : null}
      {onRetry ? <button type="button" className="secondary-button mt-3" onClick={onRetry}>{i18n.t("docUi.reload")}</button> : null}
    </div>
  );
}

export function classificationLabel(value: DocumentClassification): string {
  return i18n.t(`docUi.classifications.${value}`);
}

export function lifecycleLabel(value: DocumentLifecycleState): string {
  return i18n.t(`docUi.lifecycles.${value}`);
}

export function versionStateLabel(value: DocumentVersionState | null): string {
  return i18n.t(`docUi.versions.${value ?? "none"}`);
}

export function formatDocumentDate(value: string): string {
  return new Intl.DateTimeFormat(i18n.language === "en" ? "en-GB" : "zh-HK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Hong_Kong",
  }).format(new Date(value));
}

export function documentVersionTone(state: DocumentVersionState | null): 'primary' | 'warning' | 'neutral' {
  if (state === 'available') return 'primary';
  if (state === null || state === 'pending_upload' || state === 'pending_delete' || state === 'rejected' || state === 'scan_failed' || state === 'abandoned') return 'warning';
  return 'neutral';
}

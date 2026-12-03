import i18n from "i18next";
import { formatHkDateTime } from "@/components/ui/format-date";

import type {
  DocumentClassification,
  DocumentLifecycleState,
  DocumentVersionState,
} from "@/modules/documents/client";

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
  return formatHkDateTime(value);
}

export function documentVersionTone(state: DocumentVersionState | null): 'primary' | 'warning' | 'neutral' {
  if (state === 'available') return 'primary';
  if (state === null || state === 'pending_upload' || state === 'pending_delete' || state === 'rejected' || state === 'scan_failed' || state === 'abandoned') return 'warning';
  return 'neutral';
}

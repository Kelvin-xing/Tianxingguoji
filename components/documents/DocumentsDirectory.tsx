"use client";

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useRef, useState } from "react";

import { PageHeader, Card, Select, Empty, Button } from '@/components/ui/standard';
import { CaseSystemDataProvider } from '@/components/cases/CaseSystemData';
import { CaseDocumentCard } from './CaseDocumentCard';
import { getWorkspaceAccessSnapshot } from "@/modules/access/client";
import {
  DOCUMENT_CLASSIFICATIONS,
  DOCUMENT_LIFECYCLE_STATES,
  DOCUMENT_VERSION_STATES,
  classifyDocumentFailure,
  listDocuments,
  type DocumentClassification,
  type DocumentLifecycleState,
  type DocumentListItem,
  type DocumentVersionState,
} from "@/modules/documents/client";
import {
  classificationLabel,
  lifecycleLabel,
  versionStateLabel,
} from "./document-ui";

type LoadState = "loading" | "ready" | "unauthenticated" | "denied" | "unavailable";
type ClassificationFilter = "all" | DocumentClassification;
type LifecycleFilter = "all" | DocumentLifecycleState;
type VersionFilter = "all" | "none" | DocumentVersionState;

export function DocumentsDirectory() {
  useTranslation();
  const mounted = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [documents, setDocuments] = useState<readonly DocumentListItem[]>([]);
  const [classification, setClassification] = useState<ClassificationFilter>("all");
  const [lifecycle, setLifecycle] = useState<LifecycleFilter>("all");
  const [version, setVersion] = useState<VersionFilter>("all");

  const load = useCallback(async () => {
    controller.current?.abort();
    const nextController = new AbortController();
    controller.current = nextController;
    setState("loading");
    try {
      const [result, access] = await Promise.all([
        listDocuments(nextController.signal),
        getWorkspaceAccessSnapshot(nextController.signal),
      ]);
      if (!mounted.current || nextController.signal.aborted) return;
      if (!access.capabilities.some((capability) => String(capability) === "documents.read")) {
        setDocuments([]);
        setState("denied");
        return;
      }
      setDocuments(result.documents);
      setState("ready");
    } catch (error) {
      if (!mounted.current || nextController.signal.aborted) return;
      const failure = classifyDocumentFailure(error);
      setDocuments([]);
      setState(failure === "unauthenticated" ? "unauthenticated" : failure === "forbidden" ? "denied" : "unavailable");
    } finally {
      if (controller.current === nextController) controller.current = null;
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    queueMicrotask(() => { if (mounted.current) void load(); });
    return () => {
      mounted.current = false;
      controller.current?.abort();
    };
  }, [load]);

  const filtered = documents.filter((document) =>
    (classification === "all" || document.classification === classification)
    && (lifecycle === "all" || document.lifecycle_state === lifecycle)
    && (version === "all" || (version === "none" ? document.latest_version_state === null : document.latest_version_state === version)),
  );

  return (
    <CaseSystemDataProvider>
      <PageHeader title={i18n.t("docUi.title")} description={i18n.t("docUi.description")} />
      <Card title={i18n.t("docUi.directory")} aria-busy={state === "loading"}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Filter label={i18n.t("docUi.filterClassification")} value={classification} disabled={state !== "ready"} onChange={(value) => setClassification(value as ClassificationFilter)}>
              <option value="all">{i18n.t("docUi.allClassifications")}</option>
              {DOCUMENT_CLASSIFICATIONS.map((value) => <option value={value} key={value}>{classificationLabel(value)}</option>)}
            </Filter>
            <Filter label={i18n.t("docUi.filterLifecycle")} value={lifecycle} disabled={state !== "ready"} onChange={(value) => setLifecycle(value as LifecycleFilter)}>
              <option value="all">{i18n.t("docUi.allLifecycles")}</option>
              {DOCUMENT_LIFECYCLE_STATES.map((value) => <option value={value} key={value}>{lifecycleLabel(value)}</option>)}
            </Filter>
            <Filter label={i18n.t("docUi.filterVersion")} value={version} disabled={state !== "ready"} onChange={(value) => setVersion(value as VersionFilter)}>
              <option value="all">{i18n.t("docUi.allVersions")}</option>
              <option value="none">{versionStateLabel(null)}</option>
              {DOCUMENT_VERSION_STATES.map((value) => <option value={value} key={value}>{versionStateLabel(value)}</option>)}
            </Filter>
          </div>
        {state === "loading" ? <Empty title={i18n.t("docUi.loading")} detail={i18n.t("docUi.wait")} /> : null}
        {state === "unauthenticated" ? <Empty title={i18n.t("docUi.sessionExpired")} detail={i18n.t("docUi.relogInDetail")} action={<a href="/login" className="ui-button ui-secondary">{i18n.t("docUi.relogin")}</a>} /> : null}
        {state === "denied" ? <Empty title={i18n.t("docUi.denied")} detail={i18n.t("docUi.deniedDetail")} /> : null}
        {state === "unavailable" ? <Empty title={i18n.t("docUi.unavailable")} detail={i18n.t("docUi.retryLater")} action={<Button onClick={() => void load()}>{i18n.t("docUi.reload")}</Button>} /> : null}
        {state === "ready" && filtered.length === 0 ? <Empty title={i18n.t("docUi.empty")} detail={i18n.t("docUi.emptyDetail")} /> : null}
        {state === 'ready' && <p className="ui-muted" aria-live="polite">{i18n.t("docUi.showing", { shown: filtered.length, total: documents.length })}</p>}
      </Card>
      {state === 'ready' && filtered.map(document => <CaseDocumentCard key={document.id} document={document} showCase />)}
    </CaseSystemDataProvider>
  );
}

function Filter({
  label,
  value,
  disabled,
  onChange,
  children,
}: {
  readonly label: string;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
  readonly children: React.ReactNode;
}) {
  return (
    <Select label={label} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>{children}</Select>
  );
}

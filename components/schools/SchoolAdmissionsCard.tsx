'use client';

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatHkDate } from "@/components/ui/format-date";
import { Card, DataList, Notice, Tag } from "@/components/ui/standard";
import { ApiClientError } from "@/lib/api/client";
import {
  ADMISSION_DATE_FIELDS, listSchoolAdmissions, type SchoolAdmission,
} from "./school-admissions-client";

type LoadState = { readonly status: "loading" | "denied" | "notReady" | "error" } | { readonly status: "ready"; readonly items: readonly SchoolAdmission[] };

/**
 * Crawler-found admission records for a school (BR-051 v76). Read-only and shown as
 * found on the school's site, each with its source page and crawl date.
 */
export function SchoolAdmissionsCard({ schoolId }: { readonly schoolId: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<LoadState>({ status: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    listSchoolAdmissions(schoolId, controller.signal)
      .then(items => { if (!controller.signal.aborted) setState({ status: "ready", items }); })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: error instanceof ApiClientError && [401, 403].includes(error.status) ? "denied"
          : error instanceof ApiClientError && error.status === 404 ? "notReady" : "error" });
      });
    return () => controller.abort();
  }, [schoolId]);

  return <Card title={t("schoolAdmissions.title")}>
    {state.status === "loading" && <p className="ui-muted">{t("schoolAdmissions.loading")}</p>}
    {state.status === "denied" && <Notice warning>{t("schoolAdmissions.denied")}</Notice>}
    {state.status === "notReady" && <p className="ui-muted">{t("schoolAdmissions.notReady")}</p>}
    {state.status === "error" && <Notice warning>{t("schoolAdmissions.error")}</Notice>}
    {state.status === "ready" && (state.items.length === 0
      ? <p className="ui-muted">{t("schoolAdmissions.empty")}</p>
      : <div className="ui-stack">
        {state.items.map(item => <AdmissionRecord key={item.id} item={item} />)}
        <p className="ui-muted">{t("schoolAdmissions.disclaimer")}</p>
      </div>)}
  </Card>;
}

function AdmissionRecord({ item }: { readonly item: SchoolAdmission }) {
  const { t } = useTranslation();
  const dates = ADMISSION_DATE_FIELDS.filter(field => item[field]);
  return <section className="ui-inset ui-stack ui-admission">
    <div className="ui-row">
      <h3>{t(`schoolAdmissions.type.${item.admissionType}`)}</h3>
      {item.needsReview && <Tag tone="warning">{t("schoolAdmissions.needsReview")}</Tag>}
      {item.confidence && <Tag>{t(`schoolAdmissions.confidence.${item.confidence}`)}</Tag>}
    </div>
    {dates.length > 0
      ? <DataList items={dates.map(field => ({ label: t(`schoolAdmissions.field.${field}`), value: <span className="ui-value">{item[field]}</span> }))} />
      : <p className="ui-muted">{t("schoolAdmissions.noDates")}</p>}
    {item.application_method && <div><strong>{t("schoolAdmissions.field.application_method")}</strong><p className="ui-admission-text">{item.application_method}</p></div>}
    {item.required_materials && <details>
      <summary className="ui-link">{t("schoolAdmissions.field.required_materials")}</summary>
      <p className="ui-admission-text">{item.required_materials}</p>
    </details>}
    {item.formLinks.length > 0 && <div>
      <strong>{t("schoolAdmissions.forms")}</strong>
      <ul className="ui-admission-links">
        {item.formLinks.map(link => <li key={link.url}><a className="ui-link" href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a></li>)}
      </ul>
    </div>}
    <p className="ui-muted">
      {item.sourceUrl && <><a className="ui-link" href={item.sourceUrl} target="_blank" rel="noopener noreferrer">{t("schoolAdmissions.source")}</a> · </>}
      {t("schoolAdmissions.checkedAt", { date: formatHkDate(item.checkedAt) })}
    </p>
  </section>;
}

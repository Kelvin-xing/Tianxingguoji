"use client";

import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { PageHeader, Tag } from '@/components/ui/standard';
import { casePersonName } from './case-person-name';

export interface CaseHeaderRecord {
  readonly studentName: string;
  readonly caseNumber: string;
  readonly intakeYear: number;
  readonly admissionType: string;
  readonly primaryBindingLabel: string;
  readonly stage: string;
}

/** Presentation only: callers retain their existing authoritative access checks. */
export function CaseHeader({ record }: { record: CaseHeaderRecord }) {
  useTranslation();
  const stages: Record<string, string> = { signed: i18n.t('caseUi.stage.signed'), background_collection: i18n.t('caseUi.stageShort.background_collection'), school_selection_confirmed: i18n.t('caseUi.stageShort.school_selection_confirmed'), application_in_progress: i18n.t('caseUi.stageShort.application_in_progress'), closed: i18n.t('caseUi.stage.closed') };
  const admissions: Record<string, string> = { entry: i18n.t('caseUi.admission.entry'), s1_admission: i18n.t('caseUi.admission.s1_admission'), transfer: i18n.t('caseUi.admission.transfer') };
  return <PageHeader title={`${record.studentName} · ${record.caseNumber}`}
    description={`K12 · ${record.intakeYear} · ${admissions[record.admissionType] ?? record.admissionType} · ${casePersonName(record.primaryBindingLabel)}`}>
    <Tag tone={record.stage === 'closed' ? 'neutral' : 'primary'}>{stages[record.stage] ?? record.stage}</Tag>
  </PageHeader>;
}

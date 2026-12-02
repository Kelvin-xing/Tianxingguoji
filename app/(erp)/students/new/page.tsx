'use client'
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import Link from 'next/link'
import { StudentCreateForm } from '@/components/crm/StudentCreateForm'
import { Page, PageHeader } from '@/components/ui/standard'

export default function NewStudentPage() {
  useTranslation();
  return <Page><Link href="/students" className="ui-back">{i18n.t("studentUi.new.back")}</Link><PageHeader title={i18n.t("studentUi.new.title")} description={i18n.t("studentUi.new.description")} /><StudentCreateForm /></Page>
}

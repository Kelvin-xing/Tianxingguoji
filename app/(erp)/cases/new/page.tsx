'use client'
import Link from 'next/link'
import { useTranslation } from 'react-i18next'

import { CaseIntakeWorkspace } from '@/components/crm/CaseIntakeWorkspace'
import { Page, PageHeader } from '@/components/ui/standard'

export default function NewCasePage() {
  const { t } = useTranslation()
  return <Page><Link href="/cases" className="ui-back">{t('caseUi.list.title')}</Link><PageHeader title={t('caseUi.list.create')} description={t('caseUi.newCaseDescription')} /><CaseIntakeWorkspace /></Page>
}

import { TranslatedText } from '@/components/ui/standard'
import Link from 'next/link'

import { CaseIntakeWorkspace } from '@/components/crm/CaseIntakeWorkspace'

export default function NewCasePage() { return <div className="max-w-5xl mx-auto space-y-6"><div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}><Link href="/cases" className="quiet-link"><TranslatedText translationKey="caseUi.list.title" /></Link><span>/</span><span><TranslatedText translationKey="caseUi.list.create" /></span></div><section><div className="eyebrow">CRM · <TranslatedText translationKey="caseUi.list.title" /></div><h2 className="page-title"><TranslatedText translationKey="caseUi.list.create" /></h2><p className="page-subtitle"><TranslatedText translationKey="caseUi.newCaseDescription" /></p></section><CaseIntakeWorkspace /></div> }

import { Page, PageHeader, TranslatedText } from '@/components/ui/standard'
import { F3CaseSection } from '@/components/cases/F3CaseSection'

export default async function CloseCasePage({ params }: { params: Promise<{ caseId: string }> }) {
  const { caseId } = await params
  return <Page><PageHeader title={<TranslatedText translationKey="caseUi.manualClose" />} /><F3CaseSection caseId={caseId} section="close" /></Page>
}

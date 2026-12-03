import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { withZhCopy } from '../helpers/zh-source.ts'

test('P3 FE task list/detail use the authoritative Task DTO and routes', async () => {
  const [list, detail, client, directory, detailView] = await Promise.all([
    readFile(new URL('../../../app/(erp)/tasks/page.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../../../app/(erp)/tasks/[taskId]/page.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../../../modules/tasks/client.ts', import.meta.url), 'utf8'),
    readFile(new URL('../../../components/tasks/TasksDirectory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../../../components/tasks/TaskDetailView.tsx', import.meta.url), 'utf8'),
  ])
  assert.match(list, /<TasksDirectory \/>/)
  assert.match(detail, /<TaskDetailView taskId=\{taskId\} \/>/)
  assert.match(client, /\/api\/v1\/tasks(?:\?case_id=|"|')/)
  assert.doesNotMatch(client, /\/api\/v1\/tasks\/assigned/)
  assert.match(client, /available_transitions/)
  assert.match(directory, /listTasks\(/)
  assert.match(detailView, /available_transitions/)
  assert.match(client, /\/api\/v1\/tasks\/\$\{taskId\}/)
  assert.match(client, /task_kind/)
  assert.match(client, /allowed_actions/)
  assert.match(client, /reassign/)
  assert.match(detailView, /AutomaticTaskTransitionControls/)
  assert.doesNotMatch(`${list}\n${detail}\n${directory}\n${detailView}`, /f3-client|F3TaskWorkspace|task_type/)
})

test('P3 FE case sections keep applications/interviews/close separate and contractor redacted', async () => {
  const section = withZhCopy(await readFile(new URL('../../../components/cases/F3CaseSection.tsx', import.meta.url), 'utf8'))
  const contractor = await readFile(new URL('../../../app/(erp)/contractor/tasks/[taskId]/page.tsx', import.meta.url), 'utf8').catch(() => null)
  assert.match(section, /applications/)
  assert.match(section, /interviews/)
  assert.match(section, /Founder 結案/)
  // The retired contractor page posted placeholder completion text; it is removed, not redacted.
  assert.equal(contractor, null)
})

test('Founder case close blocks a second request and stays off after closing', async () => {
  const source = await readFile(new URL('../../../components/cases/F3CaseSection.tsx', import.meta.url), 'utf8')
  const panel = source.slice(source.indexOf('function ClosePanel'))
  assert.match(panel, /if \(phase !== 'idle'\) return;/)
  assert.match(panel, /setPhase\('busy'\)/)
  assert.match(panel, /disabled=\{phase !== 'idle'\}/)
  // A failed close must let the Founder try again and must read as a warning.
  assert.match(panel, /\.catch\(\(\) => \{ setPhase\('idle'\); setNotice\(\{ text: copy\("caseUi\.f3\.closeFailed"\), failed: true \}\)/)
  assert.match(panel, /<Notice warning=\{notice\.failed\}>/)
})

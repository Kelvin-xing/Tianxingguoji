import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path: string) => readFile(new URL(`../../../${path}`, import.meta.url), 'utf8')

test('both upload controls show the allowed types and size before a file is chosen', async () => {
  const documents = await read('components/documents/DocumentTransferControls.tsx')
  const tasks = await read('components/tasks/TaskDocumentTransferControls.tsx')
  assert.match(documents, /i18n\.t\("docUi\.transfer\.hint"\)/)
  assert.match(tasks, /t\('taskUi\.transfer\.uploadHint'\)/)
  for (const lang of ['zh-TW', 'en']) {
    const copy = JSON.parse(await read(`i18n/${lang}.json`))
    for (const text of [copy.docUi.transfer.hint, copy.docUi.transfer.notice.validation, copy.taskUi.transfer.notice.invalid]) {
      assert.match(text, /PDF/)
      assert.match(text, /10 MB/)
      // Plain wording for parents and staff: no "MiB" or "byte".
      assert.doesNotMatch(text, /MiB|byte/)
    }
  }
})

test('the task upload refuses a wrong file on selection, before hashing or any request', async () => {
  const tasks = await read('components/tasks/TaskDocumentTransferControls.tsx')
  assert.match(tasks, /onChange=\{selectFile\}/)
  assert.match(tasks, /try \{ validateDocumentUploadFile\(next\); \}\s*catch \{ event\.target\.value = ''; setFile\(null\); setNotice\('invalid'\); return; \}/)
  assert.match(tasks, /accept=\{DOCUMENT_UPLOAD_CONTENT_TYPES\.join\(","\)\}/)
  assert.match(tasks, /notice === 'invalid'\}>/)
})

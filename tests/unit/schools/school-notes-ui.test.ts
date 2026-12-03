import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { decodeView, decodeNote } from '../../../components/schools/school-notes-client.ts'

const note = { id: 'n1', body: '面試重視英文口語', pinned: false, author_display_name: '陳顧問', created_at: '2026-12-04T02:00:00Z', edited_at: null, record_version: 1, can_edit: true, can_delete: true, can_pin: true }

test('the client follows the Schools contract 9.1 routes and response shape', async () => {
  const client = await readFile('components/schools/school-notes-client.ts', 'utf8')
  assert.match(client, /`\/api\/v1\/school-directory\/\$\{encodeURIComponent\(schoolId\)\}\/notes`/)
  for (const method of ['POST', 'PATCH', 'DELETE']) assert.match(client, new RegExp(`method: "${method}"`))
  assert.match(client, /expected_record_version: note\.recordVersion/)
  const view = decodeView({ items: [note], can_create: true, pinned_limit: 3 })
  assert.equal(view.items[0].authorDisplayName, '陳顧問')
  assert.throws(() => decodeNote({ ...note, record_version: 0 }))
  assert.throws(() => decodeView({ items: [], can_create: true }))
})

test('notes sit on the school page as their own card, apart from the directory edit groups', async () => {
  const page = await readFile('app/(erp)/school-directory/page.tsx', 'utf8')
  const card = await readFile('components/schools/SchoolNotesCard.tsx', 'utf8')
  // After the basic data groups, before campuses.
  assert.ok(page.indexOf('<SchoolNotesCard') > page.indexOf('GROUPS.map(group => <Card'))
  assert.ok(page.indexOf('<SchoolNotesCard') < page.indexOf("<Card title={text('campuses')}"))
  // The card never reads or blocks on the directory editing state.
  assert.doesNotMatch(card, /editing === |maintainManualDirectory|DIRECTORY_/)
})

test('reading: pinned first, then the latest five with "show all"; writing keeps the draft on failure', async () => {
  const card = await readFile('components/schools/SchoolNotesCard.tsx', 'utf8')
  assert.match(card, /const VISIBLE_RECENT = 5;/)
  // Five in total by default, pinned ones included (Codex found 7 shown with 2 pinned).
  assert.match(card, /const ordered = \[\.\.\.pinned, \.\.\.items\.filter\(note => !note\.pinned\)\];/)
  assert.match(card, /const shown = showAll \? ordered : ordered\.slice\(0, VISIBLE_RECENT\);/)
  assert.match(card, /!showAll && ordered\.length > VISIBLE_RECENT/)
  assert.match(card, /if \(await run\(`create:\$\{body\}`[^\n]*\)\) setDraft\(""\);/)
  assert.match(card, /\(event\.metaKey \|\| event\.ctrlKey\) && event\.key === "Enter"/)
  // Buttons follow the server's per-note permissions; delete asks first.
  assert.match(card, /note\.canEdit && <Button/)
  assert.match(card, /note\.canPin && <Button/)
  assert.match(card, /note\.canDelete && <ConfirmButton/)
  assert.match(card, /!note\.pinned && pinFull/)
})

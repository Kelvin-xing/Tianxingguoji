import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('P4 Documents keeps the typed metadata/upload client routes', async () => {
  const client = await readFile(new URL('../../../components/documents/f4-client.ts', import.meta.url), 'utf8')
  assert.match(client, /\/api\/v1\/documents/)
  assert.match(client, /upload-intents/)
})

test('P4 Case Documents route remains independent from Portal/Contractor', async () => {
  const route = await readFile(new URL('../../../app/(erp)/cases/[caseId]/documents/page.tsx', import.meta.url), 'utf8')
  assert.match(route, /<CaseDocumentsPanel caseId=\{caseId\}/)
  assert.doesNotMatch(route, /portal|contractor/i)
})

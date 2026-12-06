import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { withZhCopy } from '../helpers/zh-source.ts'

test('audit workspace uses the server audit scope and cursor contract', async () => {
  const client = await readFile('components/audit/f7-client.ts', 'utf8')
  const workspace = withZhCopy(await readFile('components/audit/AuditWorkspace.tsx', 'utf8'))
  const page = await readFile('app/(erp)/audit/page.tsx', 'utf8')

  assert.match(client, /\/api\/v1\/audit\/events/)
  assert.match(client, /scope/)
  assert.match(client, /before/)
  assert.match(client, /metadata/)
  assert.match(workspace, /role === 'founder'/)
  assert.match(workspace, /載入更早記錄/)
  assert.match(workspace, /<Table headings=/)
  assert.match(workspace, /<SystemData>/)
  assert.match(workspace, /ui-history ui-stack/)
  assert.match(workspace, /item.resource_id/)
  assert.match(workspace, /item.actor_user_id/)
  assert.match(page, /AuditWorkspace/)
})

test('audit rows show readable names, keep the raw event code, and never hide an unknown code', async () => {
  const workspace = await readFile('components/audit/AuditWorkspace.tsx', 'utf8')
  assert.match(workspace, /auditLabel\('module', item\.event_type\.split\('\.'\)\[0\]\)/)
  assert.match(workspace, /<div className="ui-muted">\{item\.event_type\}<\/div>/)
  assert.match(workspace, /auditLabel\('verb', item\.action\)/)
  assert.match(workspace, /auditLabel\('resourceType', item\.resource_type\)/)
  assert.match(workspace, /defaultValue: code/)
  for (const lang of ['zh-TW', 'en']) {
    const copy = JSON.parse(await readFile(`i18n/${lang}.json`, 'utf8')).auditUi
    for (const prefix of ['access', 'cases', 'crm', 'documents', 'email', 'identity', 'tasks']) assert.ok(copy.module[prefix], `${lang} module ${prefix}`)
    for (const verb of ['create', 'update', 'delete', 'transition']) assert.ok(copy.verb[verb], `${lang} verb ${verb}`)
    // School advisor notes (schools.note.*, resource school_note).
    assert.ok(copy.module.schools && copy.verb.edit && copy.verb.pin && copy.verb.unpin && copy.resourceType.school_note, `${lang} school notes`)
    // Crawler AI settings (schools.crawler_llm_settings.update, resource crawler_llm_settings).
    assert.ok(copy.verb.update && copy.resourceType.crawler_llm_settings, `${lang} crawler settings`)
  }
})

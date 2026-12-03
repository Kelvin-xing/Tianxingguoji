import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const page = () => readFile('app/(erp)/admin/email/templates/page.tsx', 'utf8')

test('the template page edits invitation, password reset and password changed emails', async () => {
  const source = await page()
  for (const [kind, slug] of [['internal_user_invitation', 'internal-user-invitation'], ['password_reset', 'password-reset'], ['password_changed', 'password-changed']]) {
    assert.match(source, new RegExp(`kind: '${kind}', slug: '${slug}'`))
  }
  assert.match(source, /return `\/api\/v1\/email\/templates\/\$\{definition\.slug\}`/)
  // Each response must be the template that was asked for.
  assert.match(source, /row\.template_kind !== expectedKind/)
})

test('a template the backend has not shipped shows "not ready", and switching waits for a save', async () => {
  const source = await page()
  assert.match(source, /error\.status === 404 \|\| error\.code === 'NOT_FOUND'\)\)\s*return 'notReady'/)
  assert.match(source, /if \(!definition \|\| definition\.kind === selected\.kind \|\| saving \|\| attempt !== null\)\s*return;/)
  assert.match(source, /loadController\.current\?\.abort\(\)/)
})

test('the preview shows the fixed email lines in Chinese, as recipients get them', async () => {
  const source = await page()
  assert.match(source, /\.fixedLine`, \{ lng: 'zh-TW' \}/)
  assert.match(source, /\.button`, \{ lng: 'zh-TW' \}/)
  assert.doesNotMatch(source, /請在邀請有效期前|確認並設定帳戶/)
  for (const lang of ['zh-TW', 'en']) {
    const kinds = JSON.parse(await readFile(`i18n/${lang}.json`, 'utf8')).emailUi.template.kinds
    for (const name of ['invitation', 'passwordReset', 'passwordChanged']) assert.ok(kinds[name].label && kinds[name].fixedLine, `${lang} ${name}`)
  }
})

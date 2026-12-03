import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { pageTitleKeyForPath } from '../../../components/layout/workspace-navigation.ts'

const read = (path: string) => readFile(path, 'utf8')

test('login offers forgot password only for email sign-in and confirms a finished reset', async () => {
  const login = await read('app/(auth)/login/page.tsx')
  assert.match(login, /if \(authMode === 'internal-email'\) \{[\s\S]*?<InternalEmailLoginForm \/>[\s\S]*?href="\/login\/forgot"/)
  assert.match(login, /query\.reset === '1'.*loginUi\.resetDone/)
})

test('forgot password posts only the email and always shows the same sent notice', async () => {
  const page = await read('app/(auth)/login/forgot/page.tsx')
  const form = await read('app/(auth)/login/forgot/PasswordResetRequestForm.tsx')
  assert.match(form, /action="\/api\/v1\/auth\/password-resets" method="post" encType="application\/x-www-form-urlencoded"/)
  assert.deepEqual([...form.matchAll(/name="([^"]+)"/g)].map(match => match[1]), ['email'])
  assert.match(page, /sent === "1"/)
  assert.match(page, /loadAuthMode\(\) === "internal-email"/)
})

test('reset reads the token from the fragment, clears it, and posts the contract fields', async () => {
  const form = await read('app/(auth)/login/reset/PasswordResetForm.tsx')
  const page = await read('app/(auth)/login/reset/page.tsx')
  assert.match(form, /window\.location\.hash/)
  assert.match(form, /history\.replaceState/)
  assert.match(form, /action="\/api\/v1\/auth\/password-reset-completions"/)
  assert.deepEqual([...form.matchAll(/name="([^"]+)"/g)].map(match => match[1]), ['reset_credential', 'password', 'password_confirmation'])
  for (const code of ['invalid_link', 'password', 'service_unavailable']) assert.match(page, new RegExp(`${code}: "loginUi\\.reset\\.error\\.${code}"`))
  // A dead link offers a new request instead of a form that cannot succeed.
  assert.match(page, /const linkDead = error === "invalid_link"/)
})

test('reset pages have their own tab titles and copy in both languages', async () => {
  assert.equal(pageTitleKeyForPath('/login/forgot'), 'loginUi.forgot.title')
  assert.equal(pageTitleKeyForPath('/login/reset'), 'loginUi.reset.title')
  assert.equal(pageTitleKeyForPath('/login'), 'loginUi.title')
  for (const lang of ['zh-TW', 'en']) {
    const copy = JSON.parse(await read(`i18n/${lang}.json`)).loginUi
    assert.ok(copy.forgotLink && copy.resetDone && copy.forgot.sent && copy.reset.error.invalid_link, lang)
  }
})

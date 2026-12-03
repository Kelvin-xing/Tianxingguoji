import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { withZhCopy } from '../helpers/zh-source.ts'

const pagePath = new URL('../../../app/(auth)/login/page.tsx', import.meta.url)
const formPath = new URL('../../../app/(auth)/login/DatabaseTestLoginForm.tsx', import.meta.url)
const internalFormPath = new URL('../../../app/(auth)/login/InternalEmailLoginForm.tsx', import.meta.url)
const activationFormPath = new URL('../../../app/(auth)/login/activate/InviteActivationForm.tsx', import.meta.url)

test('renders mutually exclusive entries from the server auth mode', async () => {
  const source = await readFile(pagePath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' }))

  assert.match(source, /authMode = loadAuthMode\(\)/)
  assert.match(source, /authMode === 'local-synthetic'[\s\S]*name="role"/)
  assert.match(source, /authMode === 'database-test'\) return <DatabaseTestLoginForm \/>/)
  assert.match(source, /authMode === 'internal-email'\) \{\s*return \(\s*<>\s*<InternalEmailLoginForm \/>/)
  assert.match(source, /authMode === 'cognito'[\s\S]*href="\/login\/activate"/)
  assert.match(source, /return null\s*}/)
})

test('internal email login posts only email and password and exposes no registration path', async () => {
  const [page, form] = await Promise.all([
    readFile(pagePath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' })),
    readFile(internalFormPath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' })),
  ])
  assert.match(form, /action="\/api\/v1\/auth\/login"/)
  assert.match(form, /encType="application\/x-www-form-urlencoded"/)
  assert.deepEqual((form.match(/<(?:input|Input)[\s\S]*?\/>/g) ?? []).map(fieldName), ['email', 'password'])
  assert.doesNotMatch(form, /name="(?:role|next)"|localStorage|sessionStorage/)
  assert.match(page, /帳戶由 Founder 邀請建立；不提供公開註冊。/)
  assert.doesNotMatch(page, /href="\/(?:register|signup|sign-up)"/i)
})

test('invite activation reads the one-time token from the URL fragment and initializes nickname and password', async () => {
  const source = await readFile(activationFormPath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' }))
  assert.match(source, /window\.location\.hash/)
  assert.match(source, /window\.history\.replaceState/)
  assert.match(source, /name="activation_credential"/)
  assert.match(source, /name="display_name"/)
  assert.equal((source.match(/name="password(?:_confirmation)?"/g) ?? []).length, 2)
  assert.doesNotMatch(source, /localStorage|sessionStorage/)
})

test('database-test posts exactly email and password with browser credential hints', async () => {
  const source = await readFile(formPath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' }))
  const form = source.match(/<form[\s\S]*?>/)?.[0]
  const inputs = source.match(/<(?:input|Input)[\s\S]*?\/>/g) ?? []

  assert.ok(form)
  assert.match(form, /action="\/api\/v1\/auth\/login"/)
  assert.match(form, /method="post"/)
  assert.match(form, /encType="application\/x-www-form-urlencoded"/)
  assert.equal(inputs.length, 2)

  const [email, password] = inputs
  assert.match(email, /id="email"/)
  assert.match(email, /name="email"/)
  assert.match(email, /type="email"/)
  assert.match(email, /autoComplete="username"/)
  assert.match(email, /autoCapitalize="none"/)
  assert.match(email, /spellCheck=\{false\}/)
  assert.match(email, /required/)
  assert.match(password, /id="password"/)
  assert.match(password, /name="password"/)
  assert.match(password, /type="password"/)
  assert.match(password, /autoComplete="current-password"/)
  assert.match(password, /required/)

  assert.deepEqual(inputs.map(fieldName), ['email', 'password'])
  assert.doesNotMatch(source, /name="(?:role|next)"/)
  assert.doesNotMatch(source, /type="hidden"/)
})

test('pending locks duplicate submits without disabling credential inputs', async () => {
  const source = await readFile(formPath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' }))
  const inputs = source.match(/<(?:input|Input)[\s\S]*?\/>/g) ?? []
  const preventDefaultCalls = source.match(/event\.preventDefault\(\)/g) ?? []
  const lockIndex = source.indexOf('submissionLocked.current = true')
  const pendingIndex = source.indexOf('setPending(true)')

  assert.match(source, /const submissionLocked = useRef\(false\)/)
  assert.match(source, /if \(submissionLocked\.current\) \{\s*event\.preventDefault\(\)\s*return/)
  assert.equal(preventDefaultCalls.length, 1)
  assert.ok(lockIndex >= 0 && lockIndex < pendingIndex)
  assert.equal(inputs.every((input) => !/disabled/.test(input)), true)
  assert.match(source, /disabled=\{pending\}/)
  assert.match(source, /aria-busy=\{pending\}/)
  assert.match(source, /min-w-28/)
})

test('database-test has explicit labels and no activation or browser storage path', async () => {
  const source = await readFile(formPath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' }))
  const stateInitializers = [...source.matchAll(/useState\(([^)]*)\)/g)].map((match) => match[1])

  assert.match(source, /<Input label="帳戶電郵"[\s\S]*?id="email"/)
  assert.match(source, /<Input label="密碼"[\s\S]*?id="password"/)
  assert.deepEqual(stateInitializers, ['false'])
  assert.doesNotMatch(source, /\b(?:value|onChange)=/)
  assert.doesNotMatch(source, /localStorage|sessionStorage/)
  assert.doesNotMatch(source, /\/login\/activate|Cognito|香港|organization|capabilit/i)
})

test('login copy has no development explanation and authentication failure stays generic', async () => {
  const source = await readFile(pagePath, 'utf8').then(text => withZhCopy(text, { keyLiterals: 'loginUi' }))
  const databasePresentation = source.match(
    /if \(authMode === 'database-test'\) \{[\s\S]*?\n  }/,
  )?.[0]

  assert.ok(databasePresentation)
  assert.match(databasePresentation, /使用公司帳戶登入工作台。/)
  assert.doesNotMatch(databasePresentation, /合成|測試|Cognito|香港|生產/)
  assert.match(
    source,
    /authentication_failed: '登入驗證失敗，請重新嘗試或聯絡管理員。'/,
  )
  assert.match(source, /DATABASE_TEST_ERROR_CODES/)
  assert.match(source, /return FALLBACK_LOGIN_ERROR/)
})

function fieldName(input: string): string | undefined {
  return input.match(/name="([^"]+)"/)?.[1]
}

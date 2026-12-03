import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('a page crash shows a plain message, retry, home and only the opaque digest', async () => {
  const page = await readFile('app/error.tsx', 'utf8')
  assert.match(page, /^"use client";/)
  assert.match(page, /onClick=\{reset\}/)
  assert.match(page, /href="\/"/)
  assert.match(page, /error\.digest/)
  // Never show the raw error message or stack to users.
  assert.doesNotMatch(page, /error\.message|error\.stack/)
  for (const lang of ['zh-TW', 'en']) {
    const copy = JSON.parse(await readFile(`i18n/${lang}.json`, 'utf8')).errorPage
    assert.ok(copy.title && copy.detail && copy.retry && copy.home && copy.reference.includes('{{digest}}'), lang)
  }
})

test('a root layout crash has a self-contained bilingual page', async () => {
  const page = await readFile('app/global-error.tsx', 'utf8')
  assert.match(page, /<html lang="zh-TW">/)
  assert.match(page, /系統出錯了 · Something went wrong/)
  assert.match(page, /onClick=\{reset\}/)
  assert.match(page, /href="\/"/)
  assert.doesNotMatch(page, /error\.message|error\.stack|useTranslation/)
})

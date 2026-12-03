import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import i18n from 'i18next'
import { execFileSync } from 'node:child_process'
import { formatHkDate, formatHkDateTime } from '../../../components/ui/format-date.ts'

test('dates use Hong Kong time and the current language, and fall back on bad input', async () => {
  await i18n.init({ lng: 'zh-TW', resources: {} })
  // 2026-12-02 17:30 UTC is already 3 December in Hong Kong.
  assert.match(formatHkDate('2026-12-02T17:30:00Z'), /2026.*12.*3|3.*12.*2026/)
  assert.match(formatHkDateTime('2026-12-02T17:30:00Z'), /1:30|01:30/)
  await i18n.changeLanguage('en')
  assert.equal(formatHkDate('2026-12-02T17:30:00Z'), '03/12/2026')
  assert.equal(formatHkDate('not a date'), 'not a date')
  assert.equal(formatHkDateTime('not a date', '—'), '—')
})

test('pages format dates only through the shared helper', () => {
  const hits = execFileSync('grep', ['-rnE', 'toLocale(Date|Time)?String\\(|new Intl\\.DateTimeFormat\\(', 'app', 'components', '--include=*.tsx'], { encoding: 'utf8' }).split('\n').filter(Boolean)
  // Only the Today header (full weekday date) keeps its own format.
  assert.deepEqual(hits.map(line => line.split(':')[0]), ['app/(erp)/today/page.tsx'])
})

test('the helper reads its language from i18next', async () => {
  const source = await readFile('components/ui/format-date.ts', 'utf8')
  assert.match(source, /timeZone: "Asia\/Hong_Kong"/)
  assert.match(source, /i18n\.language === "en" \? "en-GB" : "zh-HK"/)
})

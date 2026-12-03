import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { isSafeReturnPath, rememberReturnPath, RETURN_PATH_MAX_AGE_MS, takeReturnPath } from '../../../components/layout/return-path.ts'

function memory() {
  const map = new Map<string, string>()
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => void map.set(key, value), removeItem: (key: string) => void map.delete(key) }
}

test('only same-site workspace paths are remembered', () => {
  for (const path of ['/students/abc', '/cases/1/applications?tab=2', '/tasks']) assert.equal(isSafeReturnPath(path), true, path)
  for (const path of ['//evil.example', '/\\evil', 'https://evil.example', '/login', '/login/reset', '/api/v1/auth/me', '/portal/workspace', '/auth/x', '', 'students']) assert.equal(isSafeReturnPath(path), false, path)
})

test('a remembered path is returned once and expires after 30 minutes', () => {
  const store = memory()
  rememberReturnPath('/cases/1', 1_000, store)
  assert.equal(takeReturnPath(2_000, store), '/cases/1')
  assert.equal(takeReturnPath(3_000, store), null)
  rememberReturnPath('/cases/2', 0, store)
  assert.equal(takeReturnPath(RETURN_PATH_MAX_AGE_MS + 1, store), null)
  rememberReturnPath('/login', 0, store)
  assert.equal(takeReturnPath(1, store), null)
  store.setItem('erp_return_to', '{bad json')
  assert.equal(takeReturnPath(1, store), null)
})

test('AppFrame remembers the page on 401 and returns there after the next good check', async () => {
  const frame = await readFile('components/layout/AppFrame.tsx', 'utf8')
  assert.match(frame, /rememberReturnPath\(`\$\{pathname\}\$\{window\.location\.search\}`\)\s*router\.replace\('\/login'\)/)
  assert.match(frame, /const back = takeReturnPath\(\)\s*if \(back && back !== `\$\{pathname\}\$\{window\.location\.search\}`\) router\.replace\(back\)/)
})

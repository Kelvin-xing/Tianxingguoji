import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// The duplicate queue and review components were retired with their routes (removed 2026-12-02, unused).
test('the student list offers no duplicate review entry', async () => {
  const page = await readFile(new URL('../../../app/(erp)/students/page.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(page, /students\.duplicates|href="\/students\/duplicates"/)
})

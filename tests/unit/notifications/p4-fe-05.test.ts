import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { withZhCopy } from '../helpers/zh-source.ts'

test('P4 notifications use recipient DTO, allowed actions and stable minimal copy', async () => {
  const client = await readFile(new URL('../../../components/notifications/f4-client.ts', import.meta.url), 'utf8')
  const workspace = withZhCopy(await readFile(new URL('../../../components/notifications/NotificationsWorkspace.tsx', import.meta.url), 'utf8'))
  const topbar = await readFile(new URL('../../../components/layout/TopBar.tsx', import.meta.url), 'utf8')
  assert.match(client, /unread-count/)
  assert.match(client, /resolve-target/)
  assert.match(workspace, /allowed_actions/)
  assert.match(workspace, /有待處理事項/)
  assert.match(workspace, /state === 'stale'/)
  assert.match(workspace, /通知資料已更新/)
  assert.match(workspace, /請重新載入後再標記已讀。/)
  assert.match(workspace, /action=\{<Button onClick=\{load\}>重新載入<\/Button>\}/)
  assert.match(topbar, /unreadCount/)
  assert.doesNotMatch(workspace, /window\.fetch|sendEmail|sendSms|portalGrant/i)
})

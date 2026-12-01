import test from 'node:test'
import assert from 'node:assert/strict'
import { PortalAccessController, type PortalGrant } from '../../components/portal/access-controller.ts'
const grant: PortalGrant = { grant_id: 'g', portal_viewer_id: 'v', fingerprint: 'fingerprint-one', expires_at: '', status: 'active', record_version: 1 }
const response = (body: object, status = 200) => new Response(JSON.stringify(body), { status })
function controller(queue: Array<Response | Error>) {
  const calls: string[] = []
  return { calls, value: new PortalAccessController('case', async (url) => {
    calls.push(String(url)); const next = queue.shift(); if (next instanceof Error) throw next
    assert.ok(next); return next
  }, async () => [], () => 'request-key') }
}
for (const failure of [response({}, 503), new Error('network')]) {
  test(`successful rotate retains one-time key after reload ${failure instanceof Error ? 'network' : '503'}`, async () => {
    const { value } = controller([response({ raw_secret_once: 'synthetic-secret' }), failure])
    await value.rotate(grant)
    assert.equal(value.snapshot().secret, 'synthetic-secret')
    assert.equal(value.snapshot().state, 'unavailable')
    value.clearSecret(); assert.equal(value.snapshot().secret, null)
  })
}
for (const status of [401, 403]) test(`reload ${status} clears key, grants and guardians`, async () => {
  const { value } = controller([response({ grants: [grant] }), response({ raw_secret_once: 'synthetic-secret' }), response({}, status)])
  await value.load(); await value.rotate(grant)
  assert.equal(value.snapshot().state, 'denied'); assert.equal(value.snapshot().secret, null)
  assert.deepEqual(value.snapshot().grants, []); assert.deepEqual(value.snapshot().guardians, [])
})
for (const action of ['revoke', 'rotate'] as const) {
  for (const [status, error] of [[403, 'deniedError'], [409, 'conflictError'], [503, 'serviceError']] as const) {
    test(`${action} ${status} gives feedback and unlocks buttons`, async () => {
      const { value } = controller([response({}, status)]); await value[action](grant)
      assert.equal(value.snapshot().error, error); assert.equal(value.snapshot().busy, false)
    })
  }
  test(`${action} network failure gives feedback`, async () => {
    const { value } = controller([new Error('offline')]); await value[action](grant)
    assert.equal(value.snapshot().error, 'networkError'); assert.equal(value.snapshot().busy, false)
  })
}
test('pending command prevents duplicate submission', async () => {
  let release!: (response: Response) => void; let calls = 0
  const value = new PortalAccessController('case', () => { calls++; return new Promise(resolve => { release = resolve }) }, async () => [], () => 'key')
  const pending = value.revoke(grant); assert.equal(value.snapshot().busy, true)
  await value.revoke(grant); assert.equal(calls, 1)
  release(response({}, 409)); await pending; assert.equal(value.snapshot().busy, false)
})
test('issue saves key before failed reload and fingerprints distinguish grants', async () => {
  const { value } = controller([response({ grants: [grant, { ...grant, fingerprint: 'fingerprint-two' }] }), response({ portal_viewer_id: 'v' }), response({ raw_secret_once: 'synthetic-secret' }), response({}, 503)])
  await value.load(); assert.notEqual(value.snapshot().grants[0].fingerprint, value.snapshot().grants[1].fingerprint)
  await value.issue('guardian'); assert.equal(value.snapshot().secret, 'synthetic-secret')
})

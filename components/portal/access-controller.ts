export type PortalAccessState = 'loading' | 'empty' | 'denied' | 'expired' | 'unavailable' | 'ready'
export interface PortalGrant {
  grant_id: string; portal_viewer_id: string; fingerprint: string; expires_at: string; status: string; record_version: number
  display_name?: string | null; relationship_type?: string | null; relationship_description?: string | null
}
export interface PortalAccessSnapshot<Guardian> {
  state: PortalAccessState
  grants: readonly PortalGrant[]
  guardians: readonly Guardian[]
  secret: string | null
  error: 'deniedError' | 'conflictError' | 'serviceError' | 'networkError' | null
  busy: boolean
}

/** Local presentation state only: never persists or logs a one-time secret. */
export class PortalAccessController<Guardian> {
  private value: PortalAccessSnapshot<Guardian> = {
    state: 'loading', grants: [], guardians: [], secret: null, error: null, busy: false,
  }
  private readonly listeners = new Set<() => void>()
  private readonly caseId: string
  private readonly request: typeof fetch
  private readonly guardianOptions: () => Promise<readonly Guardian[]>
  private readonly createKey: () => string
  constructor(caseId: string, request: typeof fetch, guardianOptions: () => Promise<readonly Guardian[]>, createKey: () => string) {
    this.caseId = caseId
    this.request = request
    this.guardianOptions = guardianOptions
    this.createKey = createKey
  }
  snapshot = () => this.value
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private update(patch: Partial<PortalAccessSnapshot<Guardian>>) {
    this.value = { ...this.value, ...patch }
    this.listeners.forEach(listener => listener())
  }
  clearSecret = () => this.update({ secret: null })
  private denied() {
    this.update({ state: 'denied', secret: null, grants: [], guardians: [], error: 'deniedError' })
  }
  async load() {
    this.update({ state: 'loading' })
    try {
      const response = await this.request(`/api/v1/cases/${this.caseId}/portal-grants`, {
        cache: 'no-store', credentials: 'same-origin',
      })
      if (response.status === 401 || response.status === 403) return this.denied()
      if (!response.ok) return this.update({ state: 'unavailable' })
      const body = await response.json() as { grants: PortalGrant[] }
      const guardians = await this.guardianOptions()
      this.update({ grants: body.grants, guardians, state: body.grants.length ? 'ready' : 'empty' })
    } catch (error) {
      // Guardian options use the existing API client, whose errors carry status.
      const status = error && typeof error === 'object' && 'status' in error ? error.status : null
      if (status === 401 || status === 403) return this.denied()
      this.update({ state: 'unavailable' })
    }
  }
  private async send(path: string, method: string, body: object) {
    const response = await this.request(`/api/v1/cases/${this.caseId}/${path}`, {
      method, cache: 'no-store', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'idempotency-key': this.createKey() },
      body: JSON.stringify(body),
    })
    if (response.ok) return response
    if (response.status === 401 || response.status === 403) this.denied()
    else this.update({ error: response.status === 409 ? 'conflictError' : 'serviceError' })
    return null
  }
  private async command(action: () => Promise<void>) {
    if (this.value.busy) return
    this.update({ busy: true, error: null })
    try { await action() }
    catch { this.update({ error: 'networkError' }) }
    finally { this.update({ busy: false }) }
  }
  issue(relationshipId: string) {
    return this.command(async () => {
      const viewer = await this.send('portal-viewers', 'POST', { guardian_relationship_id: relationshipId })
      if (!viewer) return
      const { portal_viewer_id } = await viewer.json()
      const grant = await this.send('portal-grants', 'POST', { portal_viewer_id })
      if (!grant) return
      this.update({ secret: (await grant.json()).raw_secret_once })
      await this.load()
    })
  }
  revoke(grant: PortalGrant) {
    return this.command(async () => {
      const response = await this.send(`portal-grants/${grant.grant_id}`, 'DELETE', {
        expected_version: grant.record_version, reason_code: 'manual_revoke',
      })
      if (response) await this.load()
    })
  }
  rotate(grant: PortalGrant) {
    return this.command(async () => {
      const response = await this.send(`portal-grants/${grant.grant_id}/rotate`, 'POST', {
        expected_version: grant.record_version,
      })
      if (!response) return
      this.update({ secret: (await response.json()).raw_secret_once })
      await this.load()
    })
  }
}

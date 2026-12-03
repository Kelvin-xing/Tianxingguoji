/**
 * When a session expires, remember where the user was so that signing in again brings
 * them back there instead of to the landing page. Kept per tab in sessionStorage, valid for
 * 30 minutes, used once. Only same-site workspace paths are accepted; the server still
 * checks access on arrival, so a different account simply sees its own permission result.
 */
const KEY = 'erp_return_to'
export const RETURN_PATH_MAX_AGE_MS = 30 * 60 * 1000

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function storage(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export function isSafeReturnPath(path: string): boolean {
  if (!/^\/[^/\\]/.test(path) || path.includes('\\') || path.length > 512) return false
  return !['/login', '/api', '/auth', '/portal'].some((prefix) => path === prefix || path.startsWith(`${prefix}/`) || path.startsWith(`${prefix}?`))
}

export function rememberReturnPath(path: string, now = Date.now(), store: StorageLike | null = storage()): void {
  if (!store || !isSafeReturnPath(path)) return
  try {
    store.setItem(KEY, JSON.stringify({ path, at: now }))
  } catch {
    // Storage can be full or blocked; signing in then simply lands on the default page.
  }
}

export function takeReturnPath(now = Date.now(), store: StorageLike | null = storage()): string | null {
  if (!store) return null
  try {
    const raw = store.getItem(KEY)
    store.removeItem(KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as { path?: unknown; at?: unknown }
    if (typeof value.path !== 'string' || typeof value.at !== 'number') return null
    if (now - value.at < 0 || now - value.at > RETURN_PATH_MAX_AGE_MS) return null
    return isSafeReturnPath(value.path) ? value.path : null
  } catch {
    return null
  }
}

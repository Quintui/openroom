/**
 * The team session cookie, shared by the web app (login + proxy) and the agent
 * (the whiteboard socket). After someone enters TEAM_PASSWORD they get a signed,
 * expiring token: `<issuedAt>.<hmac>`. The HMAC key is SESSION_SECRET, set on
 * both services, so they agree without a database. Rotating SESSION_SECRET signs
 * everyone out. Uses Web Crypto so it runs in Node and in Next's proxy.
 */

/** Cookie set after someone enters the team password (TEAM_PASSWORD). */
export const SESSION_COOKIE = 'openroom_session'

/** How long a sign-in lasts. */
export const SESSION_MAX_AGE_S = 60 * 60 * 24 * 30

const enc = new TextEncoder()

async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data))
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('')
}

/** Constant-time string compare (both sides are hex of the same length when valid). */
function same(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** A new session token, issued now. */
export async function createSession(secret: string, now = Date.now()) {
  const issued = String(Math.floor(now / 1000))
  return `${issued}.${await hmac(secret, `openroom:${issued}`)}`
}

/** True if `token` was signed with `secret` and is younger than SESSION_MAX_AGE_S. */
export async function verifySession(token: string | null | undefined, secret: string, now = Date.now()) {
  if (!token) return false
  const [issued, sig, ...rest] = token.split('.')
  if (!issued || !sig || rest.length || !/^\d+$/.test(issued)) return false
  const age = now / 1000 - Number(issued)
  if (age < -60 || age > SESSION_MAX_AGE_S) return false
  return same(sig, await hmac(secret, `openroom:${issued}`))
}

/** Read one cookie from a Cookie header. */
export function readCookie(header: string | null | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return undefined
}

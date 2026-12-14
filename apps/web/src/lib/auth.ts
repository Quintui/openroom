/**
 * Team password settings, shared by the proxy and the login page.
 *
 *   on      TEAM_PASSWORD and SESSION_SECRET are set: pages need the session cookie
 *   open    local dev without a password: no sign-in
 *   broken  production without both (or a password without a secret): refuse to
 *           serve anything rather than run open by accident
 */
export function authConfig() {
  const password = plain(process.env.TEAM_PASSWORD ?? '')
  const secret = process.env.SESSION_SECRET?.trim() ?? ''
  if (password && secret) return { mode: 'on', password, secret } as const
  if (password || process.env.NODE_ENV === 'production') return { mode: 'broken' } as const
  return { mode: 'open' } as const
}

/** Phones and Macs swap in curly quotes as you type ("smart punctuation"): treat them as straight. */
export function plain(s: string) {
  return s
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .trim()
}

/** Where to go after signing in: only a path on this site, never another origin. */
export function safeNext(next: string) {
  const base = 'http://openroom.invalid'
  if (!next.startsWith('/') || next.includes('\\')) return '/'
  try {
    const url = new URL(next, base)
    return url.origin === base ? url.pathname + url.search + url.hash : '/'
  } catch {
    return '/'
  }
}

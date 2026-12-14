/**
 * Google Meet links. People paste them with or without https:// (the form's
 * example has none), so normalise first, then check the exact host and code.
 */
const CODE = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/

/** `meet.google.com/abc-defg-hij` (with or without https://, query or trailing slash) → canonical https URL, or null. */
export function normalizeMeetUrl(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (url.hostname.toLowerCase() !== 'meet.google.com') return null
  const code = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()
  return CODE.test(code) ? `https://meet.google.com/${code}` : null
}

/** The meeting code (`abc-defg-hij`) of a Meet link, or null. */
export function meetCode(input: string): string | null {
  return normalizeMeetUrl(input)?.slice('https://meet.google.com/'.length) ?? null
}

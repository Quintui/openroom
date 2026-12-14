'use server'

import { timingSafeEqual } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { createSession, SESSION_COOKIE, SESSION_MAX_AGE_S } from '@openroom/shared'
import { authConfig, plain, safeNext } from '@/lib/auth'

const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Wrong passwords per IP in the last minute (in memory: one web instance is enough for a team). */
const failures = new Map<string, number[]>()
const WINDOW_MS = 60_000
const MAX_FAILURES = 5

function recentFailures(ip: string) {
  const now = Date.now()
  const recent = (failures.get(ip) ?? []).filter(t => now - t < WINDOW_MS)
  if (recent.length) failures.set(ip, recent)
  else failures.delete(ip)
  return recent
}

async function clientIp() {
  const h = await headers()
  // Railway's edge sets X-Real-IP; the last X-Forwarded-For hop is the one our proxy added
  return h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',').at(-1)?.trim() ?? 'unknown'
}

/** Check the team password, set the session cookie, go where they were headed. */
export async function signIn(_: string | null, form: FormData): Promise<string | null> {
  const auth = authConfig()
  if (auth.mode === 'open') redirect('/')
  if (auth.mode === 'broken') return 'Server not configured.'

  const ip = await clientIp()
  if (recentFailures(ip).length >= MAX_FAILURES) return 'Too many tries. Wait a minute and try again.'

  const password = plain(String(form.get('password') ?? ''))
  if (!password) return 'Enter the team password.'
  if (!same(password, auth.password)) {
    failures.set(ip, [...recentFailures(ip), Date.now()])
    return 'That’s not the team password.'
  }
  failures.delete(ip)

  const jar = await cookies()
  jar.set(SESSION_COOKIE, await createSession(auth.secret), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_MAX_AGE_S,
    path: '/',
  })
  redirect(safeNext(String(form.get('next') ?? '/')))
}

/** Forget the session cookie on this device. */
export async function signOut() {
  const jar = await cookies()
  jar.delete(SESSION_COOKIE)
  redirect('/login')
}

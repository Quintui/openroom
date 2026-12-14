'use server'

import { timingSafeEqual } from 'node:crypto'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { SESSION_COOKIE, sessionToken } from '@openroom/shared'

/** Phones and Macs swap in curly quotes as you type ("smart punctuation"): treat them as straight. */
const plain = (s: string) => s.replace(/[\u2018\u2019\u201A\u201B]/g, "'").replace(/[\u201C\u201D\u201E\u201F]/g, '"').trim()

const same = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

/** Check the team password, set the session cookie (30 days), go where they were headed. */
export async function signIn(_: string | null, form: FormData): Promise<string | null> {
  const password = process.env.TEAM_PASSWORD
  if (!password) redirect('/')
  if (!same(plain(String(form.get('password') ?? '')), plain(password))) return 'That’s not the team password.'

  const jar = await cookies()
  jar.set(SESSION_COOKIE, await sessionToken(password), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 30,
    path: '/',
  })
  const next = String(form.get('next') ?? '/')
  // only same-site paths: never bounce to another origin
  redirect(next.startsWith('/') && !next.startsWith('//') ? next : '/')
}

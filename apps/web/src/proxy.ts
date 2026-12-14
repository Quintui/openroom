import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, sessionToken } from '@openroom/shared'

/**
 * The team password. With TEAM_PASSWORD set, every page and API call needs the
 * session cookie the login page sets; without it (local dev) the app is open.
 * The whiteboard socket is checked by the agent itself (it reads the same cookie).
 */
export async function proxy(req: NextRequest) {
  const password = process.env.TEAM_PASSWORD
  if (!password) return NextResponse.next()

  const cookie = req.cookies.get(SESSION_COOKIE)?.value
  if (cookie && cookie === (await sessionToken(password))) return NextResponse.next()

  if (req.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
  }
  const login = new URL('/login', req.url)
  const back = req.nextUrl.pathname + req.nextUrl.search
  if (back !== '/') login.searchParams.set('next', back)
  return NextResponse.redirect(login)
}

export const config = {
  // everything except the login page, static files, and the whiteboard socket and
  // Recall's webhook (the agent checks those two itself)
  matcher: ['/((?!login|sync/|hooks/|_next/static|_next/image|favicon.ico).*)'],
}

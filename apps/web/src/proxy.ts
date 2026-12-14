import { NextResponse, type NextRequest } from 'next/server'
import { SESSION_COOKIE, verifySession } from '@openroom/shared'
import { authConfig } from '@/lib/auth'

/**
 * Runs before every request (except static files).
 *
 * With TEAM_PASSWORD and SESSION_SECRET set, every page and API call needs the
 * session cookie the login page sets. In local dev without a password the app
 * is open. In production without them it answers 503: never open by accident.
 *
 * The whiteboard socket and Recall's webhook skip the cookie check: the agent
 * checks those itself. Calls forwarded to the agent carry AGENT_TOKEN, so the
 * agent only answers this app.
 */
export async function proxy(req: NextRequest) {
  const auth = authConfig()
  const path = req.nextUrl.pathname

  if (auth.mode === 'broken') {
    // the login page explains what's missing
    if (path === '/login') return NextResponse.next()
    return new NextResponse('Server not configured', { status: 503 })
  }

  const checked = path !== '/login' && !path.startsWith('/sync/') && !path.startsWith('/hooks/')
  if (auth.mode === 'on' && checked && !(await verifySession(req.cookies.get(SESSION_COOKIE)?.value, auth.secret))) {
    if (path.startsWith('/api/')) return NextResponse.json({ error: 'Sign in first' }, { status: 401 })
    const login = new URL('/login', req.url)
    const back = path + req.nextUrl.search
    if (back !== '/') login.searchParams.set('next', back)
    return NextResponse.redirect(login)
  }

  return forward(req)
}

/** Pass the request on; calls for the agent get the shared token as a header. */
function forward(req: NextRequest) {
  const token = process.env.AGENT_TOKEN
  const path = req.nextUrl.pathname
  const toAgent = path === '/api/rooms' || path.startsWith('/api/rooms/') || path.startsWith('/hooks/')
  if (!token || !toAgent) return NextResponse.next()
  const headers = new Headers(req.headers)
  headers.set('x-openroom-agent-token', token)
  return NextResponse.next({ request: { headers } })
}

export const config = {
  // everything except Next's static files
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}

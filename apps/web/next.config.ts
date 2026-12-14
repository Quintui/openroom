import type { NextConfig } from 'next'

/**
 * The browser only ever talks to this app. Room API calls and the whiteboard
 * socket are forwarded to the agent server, which needs no public address of
 * its own (on Railway it's reached over the private network).
 *
 * The two URLs are read when the app is built: changing them needs a rebuild.
 */
const AGENT = process.env.AGENT_INTERNAL_URL ?? 'http://localhost:4111'
const SYNC = process.env.SYNC_INTERNAL_URL ?? 'http://localhost:4112'

const security = [
  // never inside someone else's frame (clickjacking)
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  ...(process.env.NODE_ENV === 'production'
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
]

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  // memoizes components for us: a new transcript line doesn't re-render the whole room
  reactCompiler: true,
  transpilePackages: ['@openroom/shared'],
  // SSE (live room updates) must not be buffered by gzip
  compress: false,
  async headers() {
    return [{ source: '/:path*', headers: security }]
  },
  async rewrites() {
    return [
      { source: '/api/rooms', destination: `${AGENT}/rooms` },
      { source: '/api/rooms/:path*', destination: `${AGENT}/rooms/:path*` },
      { source: '/sync/:path*', destination: `${SYNC}/:path*` },
      // Recall's transcript webhook (the agent checks the token in the URL)
      { source: '/hooks/recall/:path*', destination: `${AGENT}/recall/:path*` },
    ]
  },
}

export default nextConfig

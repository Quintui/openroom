import type { NextConfig } from 'next'

/**
 * The browser only ever talks to this app. Room API calls and the whiteboard
 * socket are forwarded to the agent server, which needs no public address of
 * its own (on Railway it's reached over the private network).
 */
const AGENT = process.env.AGENT_INTERNAL_URL ?? 'http://localhost:4111'
const SYNC = process.env.SYNC_INTERNAL_URL ?? 'http://localhost:4112'

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  transpilePackages: ['@openroom/shared'],
  // SSE (live room updates) must not be buffered by gzip
  compress: false,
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

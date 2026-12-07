import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  cacheComponents: true,
  devIndicators: false,
  partialPrefetching: true,
  transpilePackages: ['@openroom/shared'],
}

export default nextConfig

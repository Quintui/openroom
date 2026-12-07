import type { Metadata } from 'next'
import '../styles/fonts.css'
import '../styles/bright.css'
import './globals.css'
import './openroom.css'

export const metadata: Metadata = {
  title: 'openroom',
  description: 'An open-source meeting bot that draws a live board while you talk.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}

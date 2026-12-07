import type { Metadata } from 'next'
import { TooltipProvider } from '@/components/ui/tooltip'
import '../styles/fonts.css'
import '../styles/bright.css'
import './globals.css'

export const metadata: Metadata = {
  title: 'openroom',
  description: 'An open-source meeting bot that keeps a live board of your call.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
      </body>
    </html>
  )
}

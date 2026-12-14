'use client'

import { useActionState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ArrowRight, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Logo } from '@/components/room/room-header'
import { signIn } from './actions'

/** The team password page: one field, then back to the board you were opening. */
export function LoginForm() {
  const next = useSearchParams().get('next') ?? '/'
  const [error, action, pending] = useActionState(signIn, null)

  return (
    <div className="relative flex min-h-dvh items-center justify-center px-6">
      <div className="canvas-dots pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_50%_50%_at_50%_45%,black,transparent)]" />
      <form action={action} className="animate-rise relative w-full max-w-sm rounded-2xl border bg-background p-6 shadow-sm">
        <Logo className="size-8" />
        <h1 className="mt-5 text-xl font-semibold tracking-tight">Sign in to openroom</h1>
        <p className="mt-1 text-sm text-muted-foreground">Enter your team&apos;s password to open the board.</p>
        <input type="hidden" name="next" value={next} />
        <Input
          name="password"
          type="password"
          autoFocus
          required
          placeholder="Team password"
          aria-label="Team password"
          aria-invalid={!!error || undefined}
          className="mt-5 h-10"
        />
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="mt-4 h-10 w-full" disabled={pending}>
          {pending && <Loader2 className="animate-spin" />}
          Continue
          <ArrowRight />
        </Button>
      </form>
    </div>
  )
}

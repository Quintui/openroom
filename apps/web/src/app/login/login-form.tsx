'use client'

import { useActionState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ArrowRight, Loader2, LockKeyhole } from 'lucide-react'
import { BoardArt, Wordmark } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { signIn } from './actions'

export function LoginForm({ configured }: { configured: boolean }) {
  const next = useSearchParams().get('next') ?? '/'
  const [error, action, pending] = useActionState(signIn, null)
  return (
    <main className="grid min-h-dvh place-items-center bg-paper p-5">
      <section className="workspace-card w-full max-w-md overflow-hidden">
        <div className="canvas-dots grid h-44 place-items-center border-b">
          <BoardArt className="w-56" />
        </div>
        <div className="p-7 sm:p-10">
          <Wordmark />
          {configured ? (
            <>
              <h1 className="mt-6 text-2xl font-semibold tracking-tight">Sign in to your workspace</h1>
              <p className="mt-2 text-sm text-muted-foreground">Use your team password to open meeting boards.</p>
              <form action={action} className="mt-6">
                <input type="hidden" name="next" value={next} />
                <FieldGroup>
                  <Field data-invalid={!!error}>
                    <label htmlFor="password" className="text-sm font-medium">
                      Team password
                    </label>
                    <InputGroup className="h-12">
                      <InputGroupAddon>
                        <LockKeyhole className="size-4" />
                      </InputGroupAddon>
                      <InputGroupInput
                        id="password"
                        name="password"
                        type="password"
                        required
                        autoComplete="current-password"
                        placeholder="Enter password…"
                        aria-invalid={!!error}
                      />
                    </InputGroup>
                    {error && (
                      <p role="alert" className="text-sm">
                        {error}
                      </p>
                    )}
                  </Field>
                  <Button type="submit" size="lg" className="h-12" disabled={pending}>
                    {pending && <Loader2 className="animate-spin" />} Continue <ArrowRight data-icon="inline-end" />
                  </Button>
                </FieldGroup>
              </form>
            </>
          ) : (
            <div role="alert">
              <h1 className="mt-6 text-2xl font-semibold tracking-tight">Server not configured</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Set TEAM_PASSWORD and SESSION_SECRET on the web service, then redeploy. Until then nobody can sign in.
              </p>
            </div>
          )}
        </div>
      </section>
    </main>
  )
}

import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { authConfig } from '@/lib/auth'
import { LoginForm } from './login-form'

export const metadata = { title: 'Sign in · openroom' }

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  )
}

async function Login() {
  // read the settings per request, not when the page is built
  await connection()
  const { mode } = authConfig()
  if (mode === 'open') redirect('/')
  return <LoginForm configured={mode === 'on'} />
}

'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { BookOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from '@/components/ui/card'

export default function LoginPage() {
  const router = useRouter()
  const [formData, setFormData] = useState({
    username: '',
    password: '',
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [setupComplete, setSetupComplete] = useState(false)

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('setup') === 'complete') {
      setSetupComplete(true)
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSetupComplete(false)
    setLoading(true)

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      const data = await response.json()

      if (!response.ok) {
        setError(data.error || 'Sign-in failed. Check your username and password.')
        setLoading(false)
        return
      }

      router.push('/discover')
    } catch {
      setError('Could not reach Mimirr. Check your connection and try again.')
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-background px-4 py-12">
      <Card className="w-full max-w-md shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <CardHeader className="space-y-3 p-6 sm:p-8 pb-6">
          <div className="flex items-center justify-between gap-4">
            <div className="inline-flex items-center gap-2 text-foreground">
              <BookOpen size={18} strokeWidth={1.5} className="text-primary shrink-0" />
              <span className="font-serif text-lg font-medium tracking-[-0.01em] text-foreground">
                Mimirr
              </span>
            </div>
            <span className="font-mono text-xs text-foreground-muted">
              Reader sign-in
            </span>
          </div>
          <div className="space-y-1">
            <h1 className="font-serif text-2xl sm:text-[28px] font-normal leading-tight tracking-[-0.01em] text-foreground">
              Sign in to the catalog
            </h1>
            <CardDescription>
              Browse shelves, request eBooks and audiobooks, and send titles to Kindle
            </CardDescription>
          </div>
        </CardHeader>

        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4 px-6 sm:px-8 pb-6">
            {setupComplete && !error && (
              <div
                role="status"
                className="rounded-lg border border-accent-green/30 bg-accent-green/10 px-4 py-3 text-sm text-accent-green"
              >
                Administrator account created. Sign in to configure your library.
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-accent-red/30 bg-accent-red/10 px-4 py-3 text-sm text-accent-red"
              >
                {error}
              </div>
            )}
            <Input
              id="login-username"
              label="Username"
              type="text"
              autoComplete="username"
              placeholder="Username"
              value={formData.username}
              onChange={(e) =>
                setFormData({ ...formData, username: e.target.value })
              }
              disabled={loading}
              required
            />
            <Input
              id="login-password"
              label="Password"
              type="password"
              autoComplete="current-password"
              placeholder="Password"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
              disabled={loading}
              required
            />
          </CardContent>

          <CardFooter className="flex flex-col items-stretch gap-4 px-6 sm:px-8 pb-6 sm:pb-8 pt-0">
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Signing in' : 'Sign in'}
            </Button>
            <p className="text-sm text-center text-foreground-muted">
              Need a reader account?{' '}
              <Link
                href="/register"
                className="text-primary hover:text-primary-hover font-medium transition-colors duration-150 ease-unslop"
              >
                Create account
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  )
}

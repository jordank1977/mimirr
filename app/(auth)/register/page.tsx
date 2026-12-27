'use client'

import { useState } from 'react'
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

export default function RegisterPage() {
  const router = useRouter()
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    displayName: '',
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      const data = await response.json()

      if (!response.ok) {
        setError(data.error || 'Could not create account. Check your details and try again.')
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
              New reader
            </span>
          </div>
          <div className="space-y-1">
            <h1 className="font-serif text-2xl sm:text-[28px] font-normal leading-tight tracking-[-0.01em] text-foreground">
              Create a reader account
            </h1>
            <CardDescription>
              Request books and audiobooks for your shared household library
            </CardDescription>
          </div>
        </CardHeader>

        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4 px-6 sm:px-8 pb-6">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-accent-red/30 bg-accent-red/10 px-4 py-3 text-sm text-accent-red"
              >
                {error}
              </div>
            )}
            <Input
              id="register-username"
              label="Username"
              type="text"
              autoComplete="username"
              placeholder="At least 3 characters"
              value={formData.username}
              onChange={(e) =>
                setFormData({ ...formData, username: e.target.value })
              }
              disabled={loading}
              minLength={3}
              required
            />
            <Input
              id="register-email"
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="reader@example.com"
              value={formData.email}
              onChange={(e) =>
                setFormData({ ...formData, email: e.target.value })
              }
              disabled={loading}
              required
            />
            <Input
              id="register-display-name"
              label="Display name (optional)"
              type="text"
              autoComplete="name"
              placeholder="Name shown on requests"
              value={formData.displayName}
              onChange={(e) =>
                setFormData({ ...formData, displayName: e.target.value })
              }
              disabled={loading}
            />
            <Input
              id="register-password"
              label="Password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 6 characters"
              value={formData.password}
              onChange={(e) =>
                setFormData({ ...formData, password: e.target.value })
              }
              disabled={loading}
              minLength={6}
              required
            />
          </CardContent>

          <CardFooter className="flex flex-col items-stretch gap-4 px-6 sm:px-8 pb-6 sm:pb-8 pt-0">
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Creating account' : 'Create account'}
            </Button>
            <p className="text-sm text-center text-foreground-muted">
              Already registered?{' '}
              <Link
                href="/login"
                className="text-primary hover:text-primary-hover font-medium transition-colors duration-150 ease-unslop"
              >
                Sign in
              </Link>
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  )
}

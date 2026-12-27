'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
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

export default function SetupPage() {
  const router = useRouter()
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (!formData.username || !formData.email || !formData.password) {
      setError('Fill in username, email, and password')
      return
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match')
      return
    }

    if (formData.password.length < 8) {
      setError('Password must be at least 8 characters')
      return
    }

    setLoading(true)

    try {
      const response = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: formData.username,
          email: formData.email,
          password: formData.password,
          displayName: formData.username,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(
          data.error || 'Could not create administrator account. Check the server logs and try again.'
        )
      }

      router.push('/login?setup=complete')
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach Mimirr. Check your connection and try again.'
      )
    } finally {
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
              First-run setup
            </span>
          </div>
          <div className="space-y-1">
            <h1 className="font-serif text-2xl sm:text-[28px] font-normal leading-tight tracking-[-0.01em] text-foreground">
              Set up administrator access
            </h1>
            <CardDescription>
              Create the first account to connect Bookshelf, Kindle delivery, and reader access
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
              id="setup-username"
              label="Username"
              type="text"
              autoComplete="username"
              value={formData.username}
              onChange={(e) => setFormData({ ...formData, username: e.target.value })}
              placeholder="admin"
              disabled={loading}
              required
            />

            <Input
              id="setup-email"
              label="Email"
              type="email"
              autoComplete="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="admin@example.com"
              disabled={loading}
              required
            />

            <Input
              id="setup-password"
              label="Password"
              type="password"
              autoComplete="new-password"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              placeholder="At least 8 characters"
              disabled={loading}
              required
              minLength={8}
            />

            <Input
              id="setup-confirm-password"
              label="Confirm password"
              type="password"
              autoComplete="new-password"
              value={formData.confirmPassword}
              onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
              placeholder="Repeat password"
              disabled={loading}
              required
              minLength={8}
            />
          </CardContent>

          <CardFooter className="flex flex-col items-stretch gap-4 px-6 sm:px-8 pb-6 sm:pb-8 pt-0">
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? 'Creating administrator account' : 'Create administrator account'}
            </Button>
            <p className="text-xs text-foreground-muted text-center">
              This account manages library servers, Kindle delivery, and reader accounts
            </p>
          </CardFooter>
        </form>
      </Card>
    </main>
  )
}

'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

interface FormData {
  url: string
  username: string
  password: string
  libraryId: string
}

export default function BookLoreSettingsPage() {
  const [formData, setFormData] = useState<FormData>({
    url: '',
    username: '',
    password: '',
    libraryId: '',
  })
  const [initialFormData, setInitialFormData] = useState<FormData>({
    url: '',
    username: '',
    password: '',
    libraryId: '',
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testStatus, setTestStatus] = useState<{
    type: 'testing' | 'success' | 'error'
    message: string
  } | null>(null)
  const [message, setMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const hasUnsavedChanges = 
    formData.url !== initialFormData.url || 
    formData.username !== initialFormData.username || 
    formData.password !== initialFormData.password || 
    formData.libraryId !== initialFormData.libraryId

  useEffect(() => {
    fetchSettings()
  }, [])

  // Warn user when leaving page with unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault()
        e.returnValue = ''
      }
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedChanges])

  async function fetchSettings() {
    try {
      const response = await fetch('/api/settings/booklore')
      const data = await response.json()

      if (response.ok) {
        const placeholderPassword = data.hasPassword ? '••••••••' : ''
        const settings: FormData = {
          url: data.url || '',
          username: data.username || '',
          password: placeholderPassword,
          libraryId: data.libraryId || '',
        }
        setFormData(settings)
        setInitialFormData(settings)
      }
    } catch (error) {
      logToClient('error', 'Failed to fetch settings:', { error: error instanceof Error ? error.message : error })
    } finally {
      setLoading(false)
    }
  }

  async function handleTestConnection() {
    setTesting(true)
    setTestStatus({
      type: 'testing',
      message: 'Testing connection',
    })

    try {
      // Omit password if it hasn't been changed from the placeholder
      const { password, ...rest } = formData
      const payload: Omit<FormData, 'password'> & { password?: string } =
        password === '••••••••' ? rest : { ...rest, password }

      const response = await fetch('/api/settings/booklore/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Connection test failed')
      }

      setTestStatus({
        type: 'success',
        message: `Connected. ${data.message || 'Authenticated with BookLore.'}`,
      })
    } catch (error) {
      let errorMessage = error instanceof Error ? error.message : 'Connection test failed'

      if (errorMessage.includes('Authentication failed') || errorMessage.includes('401') || errorMessage.includes('403')) {
        errorMessage = 'Authentication failed. Please check your username, password, and URL.'
      }

      setTestStatus({
        type: 'error',
        message: errorMessage,
      })
    } finally {
      setTesting(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setMessage(null)

    try {
      // Omit password if it hasn't been changed from the placeholder
      const { password, ...rest } = formData
      const payload: Omit<FormData, 'password'> & { password?: string } =
        password === '••••••••' ? rest : { ...rest, password }

      const response = await fetch('/api/settings/booklore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Failed to save settings')
      }

      setMessage({
        type: 'success',
        text: 'BookLore settings saved.',
      })

      // Update initial form data to reflect saved state
      setInitialFormData(formData)
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Failed to save settings',
      })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading BookLore settings</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>BookLore</CardTitle>
          <CardDescription>
            Mimirr triggers a BookLore library scan after an eBook downloads and checks when the title is indexed for reader alerts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            {message && (
              <p
                role="status"
                className={`text-sm ${
                  message.type === 'success' ? 'text-accent-green' : 'text-accent-red'
                }`}
              >
                {message.text}
              </p>
            )}

            <Input
              id="booklore-url"
              label="Server URL"
              type="url"
              placeholder="https://booklore.example.org"
              value={formData.url}
              onChange={(e) =>
                setFormData({ ...formData, url: e.target.value })
              }
              required
            />

            <div className="grid gap-4 md:grid-cols-2">
              <Input
                id="booklore-username"
                name="booklore-username"
                label="Username"
                type="text"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                placeholder="BookLore username"
                value={formData.username}
                onChange={(e) =>
                  setFormData({ ...formData, username: e.target.value })
                }
                required
              />

              <Input
                id="booklore-password"
                name="booklore-password"
                label="Password"
                type="password"
                autoComplete="new-password"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                placeholder="BookLore password"
                value={formData.password}
                onChange={(e) =>
                  setFormData({ ...formData, password: e.target.value })
                }
                required
              />
            </div>

            <Input
              id="booklore-library-id"
              label="Library ID"
              type="text"
              placeholder="1"
              value={formData.libraryId}
              onChange={(e) =>
                setFormData({ ...formData, libraryId: e.target.value })
              }
              required
            />

            {testStatus && (
              <div
                role="status"
                className={`flex items-center gap-2 text-sm ${
                  testStatus.type === 'testing'
                    ? 'text-foreground-secondary'
                    : testStatus.type === 'success'
                    ? 'text-accent-green'
                    : 'text-accent-red'
                }`}
              >
                {testStatus.type === 'testing' && (
                  <Loader2 size={14} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none shrink-0" />
                )}
                <span>{testStatus.message}</span>
              </div>
            )}

            {hasUnsavedChanges && (
              <p className="text-xs text-accent-yellow">
                You have unsaved changes
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={handleTestConnection}
                disabled={testing || saving || !formData.url || !formData.username || !formData.password || !formData.libraryId}
              >
                {testing ? 'Testing' : 'Test connection'}
              </Button>
              <Button
                type="submit"
                disabled={saving || testing || !hasUnsavedChanges}
              >
                {saving ? 'Saving' : 'Save'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>About BookLore</CardTitle>
          <CardDescription>
            How Mimirr works with your BookLore server
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-foreground-secondary">
          <p>
            When configured, Mimirr keeps your BookLore library in sync after eBook downloads:
          </p>
          <ul className="list-disc list-inside space-y-1.5 text-foreground-muted">
            <li>Triggers a library scan right after an eBook finishes downloading</li>
            <li>Checks when the new title is indexed before sending reader alerts</li>
            <li>Reads library status only and never modifies BookLore items</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}

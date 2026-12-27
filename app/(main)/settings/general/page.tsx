'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { KINDLE_EMAIL_REGEX } from '@/lib/utils/validation'
import { UserNotificationSettingsCard } from '@/components/settings/user-notification-settings-card'

interface KindleSystemInfo {
  enabled: boolean
  configured: boolean
  fromEmail: string | null
}

export default function GeneralSettingsPage() {
  const [loading, setLoading] = useState(true)
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMessage, setProfileMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const [kindleSystem, setKindleSystem] = useState<KindleSystemInfo | null>(null)
  const [kindleEmail, setKindleEmail] = useState('')
  const [savedKindleEmail, setSavedKindleEmail] = useState('')
  const [autoSendToKindle, setAutoSendToKindle] = useState(false)
  const [kindleEmailError, setKindleEmailError] = useState('')
  const [savingKindle, setSavingKindle] = useState(false)
  const [kindleMessage, setKindleMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  const [testingKindle, setTestingKindle] = useState(false)
  const [kindleTestMessage, setKindleTestMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)
  const [copiedFromEmail, setCopiedFromEmail] = useState(false)

  useEffect(() => {
    async function fetchPreferences() {
      try {
        const response = await fetch('/api/auth/session')
        const data = await response.json()
        setUsername(data.user?.username || '')
        setEmail(data.user?.email || '')
        const kEmail = data.user?.kindleEmail || ''
        setKindleEmail(kEmail)
        setSavedKindleEmail(kEmail)
        setAutoSendToKindle(Boolean(data.user?.autoSendToKindle && kEmail))
        setKindleSystem(data.kindle ?? null)
      } catch (error) {
        logToClient('error', 'Failed to fetch preferences:', { error: error instanceof Error ? error.message : error })
      } finally {
        setLoading(false)
      }
    }

    fetchPreferences()
  }, [])

  async function handleUpdateProfile(e: React.FormEvent) {
    e.preventDefault()
    setSavingProfile(true)
    setProfileMessage(null)

    // Validate password confirmation if changing password
    if (newPassword && newPassword !== confirmPassword) {
      setProfileMessage({ type: 'error', text: 'New passwords do not match.' })
      setSavingProfile(false)
      return
    }

    try {
      const updateData: {
        username: string
        email: string
        currentPassword?: string
        newPassword?: string
      } = {
        username,
        email,
      }

      // Only include password fields if changing password
      if (newPassword) {
        if (!currentPassword) {
          setProfileMessage({
            type: 'error',
            text: 'Current password is required to set a new password.',
          })
          setSavingProfile(false)
          return
        }
        updateData.currentPassword = currentPassword
        updateData.newPassword = newPassword
      }

      const response = await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updateData),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || 'Failed to update profile')
      }

      setProfileMessage({ type: 'success', text: 'Profile saved.' })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (error) {
      setProfileMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Failed to update profile',
      })
    } finally {
      setSavingProfile(false)
    }
  }

  async function handleSaveKindle(e: React.FormEvent) {
    e.preventDefault()
    setKindleMessage(null)
    setKindleEmailError('')

    const trimmed = kindleEmail.trim()
    if (trimmed !== '' && !KINDLE_EMAIL_REGEX.test(trimmed)) {
      setKindleEmailError(
        'Must be a valid @kindle.com or @free.kindle.com address'
      )
      return
    }

    setSavingKindle(true)
    try {
      const response = await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kindleEmail: trimmed,
          autoSendToKindle: trimmed ? autoSendToKindle : false,
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save Kindle settings')
      }

      const nextSavedEmail = data.kindleEmail || ''
      setKindleEmail(nextSavedEmail)
      setSavedKindleEmail(nextSavedEmail)
      setAutoSendToKindle(Boolean(data.autoSendToKindle && nextSavedEmail))
      setKindleMessage({
        type: 'success',
        text: nextSavedEmail
          ? 'Kindle settings saved.'
          : 'Kindle email cleared and auto-send disabled.',
      })
    } catch (error) {
      setKindleMessage({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Failed to save Kindle settings',
      })
    } finally {
      setSavingKindle(false)
    }
  }

  async function handleSendKindleTest() {
    setTestingKindle(true)
    setKindleTestMessage(null)

    try {
      const response = await fetch('/api/user/kindle/test', {
        method: 'POST',
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to send test page to Kindle')
      }

      setKindleTestMessage({
        type: 'success',
        text:
          data.message ||
          'Test page sent. Check your Kindle in a few minutes.',
      })
    } catch (error) {
      setKindleTestMessage({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Failed to send test page to Kindle',
      })
    } finally {
      setTestingKindle(false)
    }
  }

  async function handleCopyFromEmail() {
    if (!kindleSystem?.fromEmail) return
    try {
      await navigator.clipboard.writeText(kindleSystem.fromEmail)
      setCopiedFromEmail(true)
      setTimeout(() => setCopiedFromEmail(false), 2000)
    } catch (error) {
      logToClient('error', 'Failed to copy sender email:', {
        error: error instanceof Error ? error.message : error,
      })
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading account settings</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>
            Update your username, email address, and password
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpdateProfile} className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2">
              <Input
                id="username"
                label="Username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                minLength={3}
              />
              <Input
                id="email"
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="border-t border-border pt-6 space-y-4">
              <div>
                <h4 className="text-sm font-medium text-foreground">Change password</h4>
                <p className="text-xs text-foreground-muted mt-0.5">
                  Leave blank to keep your current password
                </p>
              </div>

              <Input
                id="currentPassword"
                label="Current password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
              />

              <div className="grid gap-4 md:grid-cols-2">
                <Input
                  id="newPassword"
                  label="New password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={6}
                  placeholder="At least 6 characters"
                />
                <Input
                  id="confirmPassword"
                  label="Confirm new password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={6}
                  placeholder="Repeat new password"
                />
              </div>
            </div>

            {profileMessage && (
              <p
                role="status"
                className={`text-sm ${
                  profileMessage.type === 'success' ? 'text-accent-green' : 'text-accent-red'
                }`}
              >
                {profileMessage.text}
              </p>
            )}

            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? 'Saving' : 'Save profile'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {Boolean(kindleSystem?.enabled && kindleSystem?.configured) && (
        <Card>
          <CardHeader>
            <CardTitle>Kindle delivery</CardTitle>
            <CardDescription>
              Send requested or available eBooks straight to your Kindle
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {kindleSystem?.fromEmail && (
              <div className="rounded-lg border border-border bg-background-deep p-4 space-y-3">
                <p className="text-sm font-medium text-foreground">
                  How to set up Send to Kindle
                </p>
                <ol className="list-decimal list-inside space-y-2 text-xs text-foreground-secondary leading-relaxed">
                  <li>
                    Copy Mimirr&apos;s sender address:
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <code className="rounded border border-border bg-background-card px-2 py-1 font-mono text-xs text-foreground">
                        {kindleSystem.fromEmail}
                      </code>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleCopyFromEmail}
                      >
                        {copiedFromEmail ? 'Copied' : 'Copy'}
                      </Button>
                    </div>
                  </li>
                  <li>
                    Open{' '}
                    <a
                      href="https://www.amazon.com/hz/mycd/preferences/myx#/home/settings/payment"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:text-primary-hover underline"
                    >
                      Amazon Content and Devices Preferences
                    </a>{' '}
                    and scroll to the bottom of the page.
                  </li>
                  <li>
                    Under <strong className="font-medium text-foreground">Approved Personal Document E-Mail List</strong>, select{' '}
                    <strong className="font-medium text-foreground">Add a new e-mail address</strong> and paste Mimirr&apos;s sender address.
                  </li>
                  <li>
                    Open{' '}
                    <a
                      href="https://www.amazon.com/hz/mycd/digital-console/alldevices"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary hover:text-primary-hover underline"
                    >
                      Amazon Devices
                    </a>
                    , select your <strong className="font-medium text-foreground">Kindle</strong>, follow the link under it, and copy the{' '}
                    <strong className="font-medium text-foreground">Email</strong> ending in{' '}
                    <code className="rounded border border-border bg-background-card px-1.5 py-0.5 font-mono text-xs text-foreground">@kindle.com</code>.
                  </li>
                  <li>
                    Paste that <code className="rounded border border-border bg-background-card px-1.5 py-0.5 font-mono text-xs text-foreground">@kindle.com</code> address below, select{' '}
                    <strong className="font-medium text-foreground">Save Kindle settings</strong>, and select{' '}
                    <strong className="font-medium text-foreground">Send test page</strong> to verify delivery.
                  </li>
                </ol>
              </div>
            )}

            <form onSubmit={handleSaveKindle} className="space-y-4">
              <div className="space-y-1.5">
                <Input
                  id="kindleEmail"
                  label="Kindle email"
                  type="email"
                  placeholder="name@kindle.com or name@free.kindle.com"
                  value={kindleEmail}
                  onChange={(e) => {
                    const nextVal = e.target.value
                    setKindleEmail(nextVal)
                    setKindleEmailError('')
                    setKindleMessage(null)
                    if (!nextVal.trim()) {
                      setAutoSendToKindle(false)
                    }
                  }}
                  error={kindleEmailError || undefined}
                />
                <p className="text-xs text-foreground-muted">
                  Leave blank and save to turn off Kindle delivery on your account
                </p>
              </div>

              <div className="flex items-start gap-3">
                <input
                  id="autoSendToKindle"
                  type="checkbox"
                  checked={Boolean(kindleEmail.trim()) && autoSendToKindle}
                  disabled={!kindleEmail.trim()}
                  onChange={(e) => setAutoSendToKindle(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                />
                <label
                  htmlFor="autoSendToKindle"
                  className={`text-sm ${
                    kindleEmail.trim()
                      ? 'text-foreground cursor-pointer'
                      : 'text-foreground-muted cursor-not-allowed'
                  }`}
                >
                  Automatically email requested eBooks to my Kindle when available
                </label>
              </div>

              {kindleMessage && (
                <p
                  role="status"
                  className={`text-sm ${
                    kindleMessage.type === 'success' ? 'text-accent-green' : 'text-accent-red'
                  }`}
                >
                  {kindleMessage.text}
                </p>
              )}

              {kindleTestMessage && (
                <p
                  role="status"
                  className={`text-sm ${
                    kindleTestMessage.type === 'success' ? 'text-accent-green' : 'text-accent-red'
                  }`}
                >
                  {kindleTestMessage.text}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button type="submit" disabled={savingKindle}>
                  {savingKindle ? 'Saving' : 'Save Kindle settings'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSendKindleTest}
                  disabled={
                    testingKindle ||
                    savingKindle ||
                    !savedKindleEmail ||
                    kindleEmail.trim().toLowerCase() !==
                      savedKindleEmail.toLowerCase()
                  }
                >
                  {testingKindle ? 'Sending test page' : 'Send test page'}
                </Button>
              </div>

              {kindleEmail.trim() !== '' &&
                kindleEmail.trim().toLowerCase() !==
                  savedKindleEmail.toLowerCase() && (
                  <p className="text-xs text-foreground-muted">
                    Save your Kindle email first to send a test page
                  </p>
                )}
            </form>
          </CardContent>
        </Card>
      )}

      <UserNotificationSettingsCard />
    </div>
  )
}

'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { KINDLE_EMAIL_REGEX } from '@/lib/utils/validation'

interface KindleSystemInfo {
  enabled: boolean
  configured: boolean
  fromEmail: string | null
}

export default function GeneralSettingsPage() {
  const [loading, setLoading] = useState(true)
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileMessage, setProfileMessage] = useState('')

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
    setProfileMessage('')

    // Validate password confirmation if changing password
    if (newPassword && newPassword !== confirmPassword) {
      setProfileMessage('New passwords do not match')
      setSavingProfile(false)
      return
    }

    try {
      const trimmedKindleEmail = kindleEmail.trim()
      const isKindleEmailValid =
        trimmedKindleEmail === '' || KINDLE_EMAIL_REGEX.test(trimmedKindleEmail)

      const updateData: {
        username: string
        email: string
        currentPassword?: string
        newPassword?: string
        kindleEmail?: string
        autoSendToKindle?: boolean
      } = {
        username,
        email,
        ...(isKindleEmailValid
          ? {
              kindleEmail: trimmedKindleEmail,
              autoSendToKindle: trimmedKindleEmail ? autoSendToKindle : false,
            }
          : {}),
      }

      // Only include password fields if changing password
      if (newPassword) {
        if (!currentPassword) {
          setProfileMessage('Current password is required to set a new password')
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

      setProfileMessage('Profile updated successfully')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (error) {
      setProfileMessage(error instanceof Error ? error.message : 'Failed to update profile')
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
          username,
          email,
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
          ? 'Kindle delivery settings saved!'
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
          'Verification page sent! Check your Kindle device shortly.',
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
        <p className="text-foreground-muted">Loading...</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Profile Settings</CardTitle>
          <CardDescription>
            Update your account information
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleUpdateProfile} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="username" className="text-sm font-medium">
                Username
              </label>
              <Input
                id="username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                minLength={3}
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="email" className="text-sm font-medium">
                Email
              </label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="border-t border-border pt-4 mt-6">
              <p className="text-sm font-medium mb-4">Change Password (Optional)</p>

              <div className="space-y-4">
                <div className="space-y-2">
                  <label htmlFor="currentPassword" className="text-sm font-medium">
                    Current Password
                  </label>
                  <Input
                    id="currentPassword"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Leave blank to keep current password"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="newPassword" className="text-sm font-medium">
                    New Password
                  </label>
                  <Input
                    id="newPassword"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={6}
                    placeholder="Leave blank to keep current password"
                  />
                </div>

                <div className="space-y-2">
                  <label htmlFor="confirmPassword" className="text-sm font-medium">
                    Confirm New Password
                  </label>
                  <Input
                    id="confirmPassword"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    minLength={6}
                    placeholder="Confirm your new password"
                  />
                </div>
              </div>
            </div>

            {profileMessage && (
              <p className={`text-sm ${profileMessage.includes('success') ? 'text-green-600' : 'text-red-600'}`}>
                {profileMessage}
              </p>
            )}

            <Button type="submit" disabled={savingProfile}>
              {savingProfile ? 'Saving...' : 'Save Changes'}
            </Button>
          </form>
        </CardContent>
      </Card>

      {Boolean(kindleSystem?.enabled && kindleSystem?.configured) && (
        <Card>
          <CardHeader>
            <CardTitle>Kindle Delivery</CardTitle>
            <CardDescription>
              Receive requested or available eBooks directly on your Kindle
              device.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {kindleSystem?.fromEmail && (
              <div className="rounded-lg border border-primary/30 bg-primary/10 p-4 space-y-3 text-sm">
                <p className="font-medium text-foreground">
                  How to Set Up Send to Kindle
                </p>
                <ol className="list-decimal list-inside space-y-2 text-xs text-foreground-muted">
                  <li>
                    Copy Mimirr&apos;s sender address:
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <code className="px-2 py-1 rounded bg-background border border-border text-xs text-foreground">
                        {kindleSystem.fromEmail}
                      </code>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={handleCopyFromEmail}
                      >
                        {copiedFromEmail ? 'Copied!' : 'Copy'}
                      </Button>
                    </div>
                  </li>
                  <li>
                    Open{' '}
                    <a
                      href="https://www.amazon.com/hz/mycd/preferences/myx#/home/settings/payment"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline hover:opacity-80"
                    >
                      Amazon Content &amp; Devices Preferences
                    </a>{' '}
                    and scroll all the way to the bottom of the page.
                  </li>
                  <li>
                    Expand <strong className="text-foreground">Personal Document Settings</strong>, then under{' '}
                    <strong className="text-foreground">Approved Personal Document E-mail List</strong>, click{' '}
                    <strong className="text-foreground">Add a new approved e-mail address</strong> and paste Mimirr&apos;s sender address.
                  </li>
                  <li>
                    To find your Kindle email address, open{' '}
                    <a
                      href="https://www.amazon.com/hz/mycd/digital-console/alldevices"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline hover:opacity-80"
                    >
                      Amazon Devices
                    </a>
                    , click on your <strong className="text-foreground">Kindle</strong>, click the blue link that appears under it, and copy the{' '}
                    <strong className="text-foreground">Email</strong> listed on that page.
                  </li>
                  <li>
                    Paste that <code className="px-1 py-0.5 rounded bg-background border border-border text-foreground">@kindle.com</code> email below, click{' '}
                    <strong className="text-foreground">Save Kindle Settings</strong>, and click{' '}
                    <strong className="text-foreground">Send Test Page to Kindle</strong> to verify delivery.
                  </li>
                </ol>
              </div>
            )}

            <form onSubmit={handleSaveKindle} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="kindleEmail"
                  className="text-sm font-medium text-foreground"
                >
                  Kindle Email Address
                </label>
                <Input
                  id="kindleEmail"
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
                  Leave blank and save to disable Kindle delivery on your
                  account.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <input
                  id="autoSendToKindle"
                  type="checkbox"
                  checked={Boolean(kindleEmail.trim()) && autoSendToKindle}
                  disabled={!kindleEmail.trim()}
                  onChange={(e) => setAutoSendToKindle(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                />
                <label
                  htmlFor="autoSendToKindle"
                  className={`text-sm ${
                    kindleEmail.trim()
                      ? 'text-foreground cursor-pointer'
                      : 'text-foreground-muted cursor-not-allowed'
                  }`}
                >
                  Automatically email requested eBooks to my Kindle when
                  available
                </label>
              </div>

              {kindleMessage && (
                <p
                  className={`text-sm ${
                    kindleMessage.type === 'success'
                      ? 'text-green-600 dark:text-green-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {kindleMessage.text}
                </p>
              )}

              {kindleTestMessage && (
                <div
                  className={`px-4 py-3 rounded-md text-sm ${
                    kindleTestMessage.type === 'success'
                      ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-600 dark:text-green-400'
                      : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
                  }`}
                >
                  {kindleTestMessage.text}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button type="submit" disabled={savingKindle}>
                  {savingKindle ? 'Saving...' : 'Save Kindle Settings'}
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
                  {testingKindle
                    ? 'Sending Test Page...'
                    : 'Send Test Page to Kindle'}
                </Button>
              </div>

              {kindleEmail.trim() !== '' &&
                kindleEmail.trim().toLowerCase() !==
                  savedKindleEmail.toLowerCase() && (
                  <p className="text-xs text-foreground-muted">
                    Save your Kindle email first to send a test page.
                  </p>
                )}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

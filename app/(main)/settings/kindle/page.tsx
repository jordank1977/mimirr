'use client'

import { useEffect, useState } from 'react'
import { logToClient } from '@/lib/utils/client-logger'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

interface KindleFormState {
  enabled: boolean
  smtpHost: string
  smtpPort: number
  smtpSecure: boolean
  smtpUsername: string
  smtpPassword: string
  fromEmail: string
  fromName: string
  bookshelfRemotePathPrefix: string
  mimirrLocalPathPrefix: string
  maxAttachmentSizeMiB: number
}

const DEFAULT_FORM_STATE: KindleFormState = {
  enabled: false,
  smtpHost: '',
  smtpPort: 587,
  smtpSecure: false,
  smtpUsername: '',
  smtpPassword: '',
  fromEmail: '',
  fromName: 'Mimirr Library',
  bookshelfRemotePathPrefix: '/books',
  mimirrLocalPathPrefix: '/books',
  maxAttachmentSizeMiB: 17,
}

export default function KindleSettingsPage() {
  const [formData, setFormData] = useState<KindleFormState>(DEFAULT_FORM_STATE)
  const [initialFormData, setInitialFormData] =
    useState<KindleFormState>(DEFAULT_FORM_STATE)
  const [hasPassword, setHasPassword] = useState(false)
  const [configured, setConfigured] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState<{
    type: 'success' | 'error'
    text: string
  } | null>(null)

  const [testRecipientEmail, setTestRecipientEmail] = useState('')
  const [smtpTestStatus, setSmtpTestStatus] = useState<{
    type: 'testing' | 'success' | 'error'
    message: string
  } | null>(null)
  const [mountTestStatus, setMountTestStatus] = useState<{
    type: 'testing' | 'success' | 'error'
    message: string
    sampleFileChecked?: string | null
  } | null>(null)

  const hasUnsavedChanges =
    formData.enabled !== initialFormData.enabled ||
    formData.smtpHost !== initialFormData.smtpHost ||
    formData.smtpPort !== initialFormData.smtpPort ||
    formData.smtpSecure !== initialFormData.smtpSecure ||
    formData.smtpUsername !== initialFormData.smtpUsername ||
    formData.smtpPassword.length > 0 ||
    formData.fromEmail !== initialFormData.fromEmail ||
    formData.fromName !== initialFormData.fromName ||
    formData.bookshelfRemotePathPrefix !==
      initialFormData.bookshelfRemotePathPrefix ||
    formData.mimirrLocalPathPrefix !== initialFormData.mimirrLocalPathPrefix ||
    formData.maxAttachmentSizeMiB !== initialFormData.maxAttachmentSizeMiB

  useEffect(() => {
    fetchSettings()
  }, [])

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
      const response = await fetch('/api/settings/kindle')
      const data = await response.json()

      if (response.ok) {
        const nextState: KindleFormState = {
          enabled: Boolean(data.enabled),
          smtpHost: data.smtpHost || '',
          smtpPort: typeof data.smtpPort === 'number' ? data.smtpPort : 587,
          smtpSecure: Boolean(data.smtpSecure),
          smtpUsername: data.smtpUsername || '',
          smtpPassword: '',
          fromEmail: data.fromEmail || '',
          fromName: data.fromName || 'Mimirr Library',
          bookshelfRemotePathPrefix: data.bookshelfRemotePathPrefix || '/books',
          mimirrLocalPathPrefix: data.mimirrLocalPathPrefix || '/books',
          maxAttachmentSizeMiB:
            typeof data.maxAttachmentSizeMiB === 'number'
              ? data.maxAttachmentSizeMiB
              : 17,
        }
        setFormData(nextState)
        setInitialFormData(nextState)
        setHasPassword(Boolean(data.hasPassword))
        setConfigured(Boolean(data.configured))
        setTestRecipientEmail((prev) => prev || data.fromEmail || '')
      } else {
        setSaveMessage({
          type: 'error',
          text: data.error || 'Failed to load Kindle settings',
        })
      }
    } catch (error) {
      logToClient('error', 'Failed to fetch Kindle settings:', {
        error: error instanceof Error ? error.message : error,
      })
      setSaveMessage({
        type: 'error',
        text: 'Failed to load Kindle settings',
      })
    } finally {
      setLoading(false)
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setSaveMessage(null)

    try {
      const payload = {
        enabled: formData.enabled,
        smtpHost: formData.smtpHost,
        smtpPort: formData.smtpPort,
        smtpSecure: formData.smtpSecure,
        smtpUsername: formData.smtpUsername,
        ...(formData.smtpPassword
          ? { smtpPassword: formData.smtpPassword }
          : {}),
        fromEmail: formData.fromEmail,
        fromName: formData.fromName,
        bookshelfRemotePathPrefix: formData.bookshelfRemotePathPrefix,
        mimirrLocalPathPrefix: formData.mimirrLocalPathPrefix,
        maxAttachmentSizeMiB: formData.maxAttachmentSizeMiB,
      }

      const response = await fetch('/api/settings/kindle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save Kindle settings')
      }

      const savedState: KindleFormState = {
        enabled: Boolean(data.enabled),
        smtpHost: data.smtpHost || formData.smtpHost,
        smtpPort:
          typeof data.smtpPort === 'number' ? data.smtpPort : formData.smtpPort,
        smtpSecure: Boolean(data.smtpSecure),
        smtpUsername: data.smtpUsername ?? formData.smtpUsername,
        smtpPassword: '',
        fromEmail: data.fromEmail || formData.fromEmail,
        fromName: data.fromName || formData.fromName,
        bookshelfRemotePathPrefix:
          data.bookshelfRemotePathPrefix || formData.bookshelfRemotePathPrefix,
        mimirrLocalPathPrefix:
          data.mimirrLocalPathPrefix || formData.mimirrLocalPathPrefix,
        maxAttachmentSizeMiB:
          typeof data.maxAttachmentSizeMiB === 'number'
            ? data.maxAttachmentSizeMiB
            : formData.maxAttachmentSizeMiB,
      }

      setFormData(savedState)
      setInitialFormData(savedState)
      setHasPassword(Boolean(data.hasPassword))
      setConfigured(Boolean(data.configured))
      setSaveMessage({
        type: 'success',
        text: 'Kindle delivery settings saved successfully!',
      })
    } catch (error) {
      setSaveMessage({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Failed to save Kindle settings',
      })
    } finally {
      setSaving(false)
    }
  }

  async function handleTestSmtp() {
    setSmtpTestStatus({
      type: 'testing',
      message: 'Testing SMTP connection and sending diagnostic email...',
    })

    try {
      const response = await fetch('/api/settings/kindle/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'smtp',
          recipientEmail: testRecipientEmail.trim(),
          settings: {
            smtpHost: formData.smtpHost,
            smtpPort: formData.smtpPort,
            smtpSecure: formData.smtpSecure,
            smtpUsername: formData.smtpUsername,
            ...(formData.smtpPassword
              ? { smtpPassword: formData.smtpPassword }
              : {}),
            fromEmail: formData.fromEmail,
            fromName: formData.fromName,
          },
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'SMTP test failed')
      }

      setSmtpTestStatus({
        type: 'success',
        message: data.message || 'SMTP connection verified and test email sent.',
      })
    } catch (error) {
      setSmtpTestStatus({
        type: 'error',
        message: error instanceof Error ? error.message : 'SMTP test failed',
      })
    }
  }

  async function handleVerifyMount() {
    setMountTestStatus({
      type: 'testing',
      message: 'Verifying local eBook mount and Bookshelf path mapping...',
    })

    try {
      const response = await fetch('/api/settings/kindle/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'mount',
          settings: {
            bookshelfRemotePathPrefix: formData.bookshelfRemotePathPrefix,
            mimirrLocalPathPrefix: formData.mimirrLocalPathPrefix,
          },
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || 'Mount verification failed')
      }

      setMountTestStatus({
        type: 'success',
        message: data.message || 'Local library mount verified.',
        sampleFileChecked: data.sampleFileChecked ?? null,
      })
    } catch (error) {
      setMountTestStatus({
        type: 'error',
        message:
          error instanceof Error ? error.message : 'Mount verification failed',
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

  const statusBadge = formData.enabled
    ? configured
      ? {
          label: 'Configured',
          className:
            'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300 border border-green-200 dark:border-green-800',
        }
      : {
          label: 'Incomplete',
          className:
            'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300 border border-yellow-200 dark:border-yellow-800',
        }
    : {
        label: 'Disabled',
        className:
          'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 border border-border',
      }

  return (
    <div className="space-y-8">
      <form onSubmit={handleSave} className="space-y-8">
        {/* Status & Enablement Card */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <CardTitle>Send to Kindle Delivery</CardTitle>
                <CardDescription>
                  Configure SMTP relay and read-only eBook library mount access
                  so users can send eBooks directly to their Kindle devices.
                </CardDescription>
              </div>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${statusBadge.className}`}
              >
                {statusBadge.label}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {saveMessage && (
              <div
                className={`px-4 py-3 rounded-md ${
                  saveMessage.type === 'success'
                    ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-600 dark:text-green-400'
                    : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
                }`}
              >
                {saveMessage.text}
              </div>
            )}

            <div className="flex items-center justify-between gap-4">
              <div>
                <label
                  htmlFor="kindle-enabled"
                  className="font-medium text-foreground cursor-pointer"
                >
                  Enable Send to Kindle
                </label>
                <p className="text-sm text-foreground-muted">
                  Allow users with a configured @kindle.com or @free.kindle.com
                  address to receive eBooks automatically or on demand.
                </p>
              </div>
              <input
                id="kindle-enabled"
                type="checkbox"
                checked={formData.enabled}
                onChange={(e) =>
                  setFormData({ ...formData, enabled: e.target.checked })
                }
                className="w-5 h-5 accent-primary cursor-pointer"
              />
            </div>
          </CardContent>
        </Card>

        {/* SMTP Relay Card */}
        <Card>
          <CardHeader>
            <CardTitle>SMTP Relay</CardTitle>
            <CardDescription>
              Outbound mail transport used to deliver repaired eBooks to
              Amazon&apos;s Personal Document Service.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <Input
              label="SMTP Host"
              type="text"
              placeholder="smtp.gmail.com"
              value={formData.smtpHost}
              onChange={(e) =>
                setFormData({ ...formData, smtpHost: e.target.value })
              }
              required
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <Input
                label="SMTP Port"
                type="number"
                min={1}
                max={65535}
                value={formData.smtpPort}
                onChange={(e) => {
                  const parsed = Number.parseInt(e.target.value, 10)
                  setFormData({
                    ...formData,
                    smtpPort: Number.isNaN(parsed) ? 587 : parsed,
                  })
                }}
                required
              />

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="smtp-secure"
                    className="text-sm font-medium text-foreground cursor-pointer"
                  >
                    Implicit SSL/TLS (Port 465)
                  </label>
                  <input
                    id="smtp-secure"
                    type="checkbox"
                    checked={formData.smtpSecure}
                    onChange={(e) => {
                      const nextSecure = e.target.checked
                      setFormData((prev) => ({
                        ...prev,
                        smtpSecure: nextSecure,
                        smtpPort:
                          nextSecure && prev.smtpPort === 587
                            ? 465
                            : !nextSecure && prev.smtpPort === 465
                              ? 587
                              : prev.smtpPort,
                      }))
                    }}
                    className="w-5 h-5 accent-primary cursor-pointer"
                  />
                </div>
                <p className="text-xs text-foreground-muted">
                  OFF = STARTTLS on Port 587 (recommended) &bull; ON = Implicit
                  SSL/TLS on Port 465
                </p>
              </div>
            </div>

            <Input
              label="SMTP Username"
              type="text"
              placeholder="your-account@gmail.com"
              value={formData.smtpUsername}
              onChange={(e) =>
                setFormData({ ...formData, smtpUsername: e.target.value })
              }
            />

            <Input
              label="SMTP Password"
              type="password"
              placeholder={
                hasPassword
                  ? '•••••••• (leave blank to keep existing)'
                  : '16-character App Password or SMTP secret'
              }
              value={formData.smtpPassword}
              onChange={(e) =>
                setFormData({ ...formData, smtpPassword: e.target.value })
              }
            />

            <div className="space-y-1.5">
              <Input
                label="From Email"
                type="email"
                placeholder="your-account@gmail.com"
                value={formData.fromEmail}
                onChange={(e) =>
                  setFormData({ ...formData, fromEmail: e.target.value })
                }
                required
              />
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Must match your authenticated SMTP identity/domain so SPF &amp;
                DKIM pass without Amazon verification prompts.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <Input
                label="From Display Name"
                type="text"
                placeholder="Mimirr Library"
                value={formData.fromName}
                onChange={(e) =>
                  setFormData({ ...formData, fromName: e.target.value })
                }
              />

              <div className="space-y-1.5">
                <Input
                  label="Max Raw Book Size (MiB)"
                  type="number"
                  min={1}
                  max={35}
                  step="0.5"
                  value={formData.maxAttachmentSizeMiB}
                  onChange={(e) => {
                    const parsed = Number.parseFloat(e.target.value)
                    setFormData({
                      ...formData,
                      maxAttachmentSizeMiB: Number.isNaN(parsed) ? 17 : parsed,
                    })
                  }}
                  required
                />
                <p className="text-xs text-foreground-muted">
                  17 MiB raw &asymp; 23.3 MB Base64 MIME (safe for Gmail&apos;s
                  25 MB limit). Increase up to 34 MiB for AWS SES or Fastmail.
                </p>
              </div>
            </div>

            {/* Test SMTP Section */}
            <div className="border-t border-border pt-4 space-y-4">
              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1 w-full">
                  <Input
                    label="Test Recipient Email"
                    type="email"
                    placeholder="recipient@example.com"
                    value={testRecipientEmail}
                    onChange={(e) => setTestRecipientEmail(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleTestSmtp}
                  disabled={
                    smtpTestStatus?.type === 'testing' ||
                    saving ||
                    !formData.smtpHost.trim() ||
                    !formData.fromEmail.trim() ||
                    !testRecipientEmail.trim()
                  }
                  className="w-full sm:w-auto"
                >
                  {smtpTestStatus?.type === 'testing'
                    ? 'Sending Test Email...'
                    : 'Send Test Email'}
                </Button>
              </div>

              {smtpTestStatus && (
                <div
                  className={`px-4 py-3 rounded-md text-sm ${
                    smtpTestStatus.type === 'testing'
                      ? 'bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400'
                      : smtpTestStatus.type === 'success'
                        ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-600 dark:text-green-400'
                        : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {smtpTestStatus.type === 'testing' && (
                      <div className="animate-spin rounded-full h-4 w-4 border-2 border-blue-600 border-t-transparent flex-shrink-0" />
                    )}
                    <span>{smtpTestStatus.message}</span>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* eBook Library Mount & Path Mapping Card */}
        <Card>
          <CardHeader>
            <CardTitle>eBook Library Mount &amp; Path Mapping</CardTitle>
            <CardDescription>
              Map Bookshelf&apos;s reported file path prefix to Mimirr&apos;s
              local read-only (<code className="text-xs">:ro</code>) directory
              mount.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-1.5">
              <Input
                label="Bookshelf (eBooks) Path Prefix"
                type="text"
                placeholder="/books or /data/media/books"
                value={formData.bookshelfRemotePathPrefix}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    bookshelfRemotePathPrefix: e.target.value,
                  })
                }
                required
              />
              <p className="text-xs text-foreground-muted">
                Root path prefix that your Bookshelf eBook instance reports in{' '}
                <code className="text-xs">/api/v1/bookfile</code>.
              </p>
            </div>

            <div className="space-y-1.5">
              <Input
                label="Mimirr Local Mount Path"
                type="text"
                placeholder="/books"
                value={formData.mimirrLocalPathPrefix}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    mimirrLocalPathPrefix: e.target.value,
                  })
                }
                required
              />
              <p className="text-xs text-foreground-muted">
                Local directory path inside the Mimirr container mounted
                read-only (<code className="text-xs">:ro</code>) to the same
                eBook library.
              </p>
            </div>

            <div className="space-y-3">
              <Button
                type="button"
                variant="outline"
                onClick={handleVerifyMount}
                disabled={
                  mountTestStatus?.type === 'testing' ||
                  saving ||
                  !formData.bookshelfRemotePathPrefix.trim() ||
                  !formData.mimirrLocalPathPrefix.trim()
                }
              >
                {mountTestStatus?.type === 'testing'
                  ? 'Verifying Mount...'
                  : 'Verify Library Mount & Read Access'}
              </Button>

              {mountTestStatus && (
                <div
                  className={`px-4 py-3 rounded-md text-sm ${
                    mountTestStatus.type === 'testing'
                      ? 'bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400'
                      : mountTestStatus.type === 'success'
                        ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 text-green-600 dark:text-green-400'
                        : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {mountTestStatus.type === 'testing' && (
                      <div className="animate-spin rounded-full h-4 w-4 mt-0.5 border-2 border-blue-600 border-t-transparent flex-shrink-0" />
                    )}
                    <div className="space-y-1 min-w-0">
                      <p className="break-words">{mountTestStatus.message}</p>
                      {mountTestStatus.sampleFileChecked && (
                        <p className="text-xs opacity-90 break-all">
                          Verified sample file:{' '}
                          <code>{mountTestStatus.sampleFileChecked}</code>
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {hasUnsavedChanges && (
              <div className="px-4 py-3 rounded-md bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 text-yellow-600 dark:text-yellow-400">
                <div className="flex items-center gap-2 text-sm">
                  <svg
                    className="w-4 h-4 flex-shrink-0"
                    fill="currentColor"
                    viewBox="0 0 20 20"
                  >
                    <path
                      fillRule="evenodd"
                      d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <span>You have unsaved changes</span>
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={saving || !hasUnsavedChanges}
              className="w-full sm:w-auto"
            >
              {saving ? 'Saving...' : 'Save Kindle Settings'}
            </Button>
          </CardContent>
        </Card>
      </form>

      {/* Homelab Best Practices Info Card */}
      <Card>
        <CardHeader>
          <CardTitle>Homelab Best Practices</CardTitle>
          <CardDescription>
            Recommended setup for reliable, zero-maintenance Kindle delivery.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-foreground-muted">
          <ul className="list-disc list-inside space-y-2">
            <li>
              <strong className="text-foreground">
                Gmail 2FA &amp; App Passwords:
              </strong>{' '}
              If using Gmail SMTP, enable 2-Step Verification and generate a
              16-character Google App Password instead of your primary account
              password.
            </li>
            <li>
              <strong className="text-foreground">
                Prevent Gmail 15 GB Sent Mail Quota Exhaustion:
              </strong>{' '}
              Create a Gmail filter matching{' '}
              <code className="text-xs px-1.5 py-0.5 rounded bg-background-hover text-foreground">
                from:me has:attachment
              </code>{' '}
              with action <em>Delete it</em> so outbound book attachments do not
              fill up your Google storage.
            </li>
            <li>
              <strong className="text-foreground">
                Non-Destructive Pre-Flight Auto-Healing:
              </strong>{' '}
              Your library mount stays strictly read-only (
              <code className="text-xs">:ro</code>). Mimirr converts{' '}
              <code className="text-xs">.azw3</code>/
              <code className="text-xs">.mobi</code>/
              <code className="text-xs">.kepub</code> to{' '}
              <code className="text-xs">.epub</code>, repairs Amazon{' '}
              <code className="text-xs">E999</code> UTF-8/XHTML/cover defects,
              and downscales oversized images under your MiB limit in ephemeral
              temp storage.
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  )
}

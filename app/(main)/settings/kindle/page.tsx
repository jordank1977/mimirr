'use client'

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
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
  clearSmtpPassword: boolean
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
  clearSmtpPassword: false,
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
    formData.clearSmtpPassword ||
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
          clearSmtpPassword: false,
          fromEmail: data.fromEmail || '',
          fromName: data.fromName || 'Mimirr Library',
          bookshelfRemotePathPrefix: data.bookshelfRemotePathPrefix || '',
          mimirrLocalPathPrefix: data.mimirrLocalPathPrefix || '',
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
        clearSmtpPassword: formData.clearSmtpPassword,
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
        clearSmtpPassword: false,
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
        text: 'Kindle delivery settings saved.',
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
      message: 'Sending test email',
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
      message: 'Checking library mount and path mapping',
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
        <p className="text-sm text-foreground-muted">Loading Kindle settings</p>
      </div>
    )
  }

  const statusIndicator = formData.enabled
    ? configured
      ? {
          label: 'Configured',
          dotClass: 'bg-accent-green',
          textClass: 'text-foreground-secondary',
        }
      : {
          label: 'Incomplete',
          dotClass: 'bg-accent-yellow',
          textClass: 'text-accent-yellow',
        }
    : {
        label: 'Disabled',
        dotClass: 'bg-foreground-muted/50',
        textClass: 'text-foreground-muted',
      }

  return (
    <div className="space-y-8">
      <form onSubmit={handleSave} className="space-y-8">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <CardTitle>Send to Kindle</CardTitle>
                <CardDescription>
                  Configure SMTP relay and read-only eBook library mount access so readers can send eBooks to their Kindle devices.
                </CardDescription>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-xs tabular-nums ${statusIndicator.textClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusIndicator.dotClass}`} />
                {statusIndicator.label}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {saveMessage && (
              <p
                role="status"
                className={`text-sm ${
                  saveMessage.type === 'success' ? 'text-accent-green' : 'text-accent-red'
                }`}
              >
                {saveMessage.text}
              </p>
            )}

            <div className="flex items-start gap-3">
              <input
                id="kindle-enabled"
                type="checkbox"
                checked={formData.enabled}
                onChange={(e) =>
                  setFormData({ ...formData, enabled: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer"
              />
              <label htmlFor="kindle-enabled" className="cursor-pointer">
                <span className="block text-sm font-medium text-foreground">
                  Enable Send to Kindle
                </span>
                <span className="block text-xs text-foreground-muted mt-0.5">
                  Allow readers with a configured @kindle.com or @free.kindle.com address to receive eBooks automatically or on demand
                </span>
              </label>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>SMTP relay</CardTitle>
            <CardDescription>
              Outbound mail transport used to send prepared eBooks to Amazon&apos;s Personal Document Service.
            </CardDescription>
            <p className="text-xs text-foreground-muted">
              Email Alerts also send through this SMTP login.
            </p>
          </CardHeader>
          <CardContent className="space-y-6">
            <Input
              id="kindle-smtp-host"
              label="SMTP host"
              type="text"
              placeholder="smtp.gmail.com"
              value={formData.smtpHost}
              onChange={(e) =>
                setFormData({ ...formData, smtpHost: e.target.value })
              }
              required={formData.enabled}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <Input
                id="kindle-smtp-port"
                label="SMTP port"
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
                required={formData.enabled}
              />

              <div className="space-y-1.5 pt-1 md:pt-7">
                <div className="flex items-start gap-3">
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
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer"
                  />
                  <label
                    htmlFor="smtp-secure"
                    className="cursor-pointer"
                  >
                    <span className="block text-sm font-medium text-foreground">
                      Implicit TLS (port 465)
                    </span>
                    <span className="block text-xs text-foreground-muted mt-0.5">
                      Leave off for STARTTLS on port 587, or turn on for implicit TLS on port 465
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                id="kindle-smtp-username"
                name="smtp-username"
                label="SMTP username"
                type="text"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                placeholder="your-account@gmail.com"
                value={formData.smtpUsername}
                onChange={(e) =>
                  setFormData({ ...formData, smtpUsername: e.target.value })
                }
              />

              <div className="space-y-1.5">
                <Input
                  id="kindle-smtp-password"
                  name="smtp-password"
                  label="SMTP password"
                  type="password"
                  autoComplete="new-password"
                  data-1p-ignore
                  data-lpignore="true"
                  data-bwignore
                  placeholder={
                    formData.clearSmtpPassword
                      ? 'Saved password will be removed when you save'
                      : hasPassword
                        ? 'Saved. Leave blank to keep it.'
                        : '16-character App Password or SMTP secret'
                  }
                  value={formData.smtpPassword}
                  onChange={(e) =>
                    setFormData({ ...formData, smtpPassword: e.target.value })
                  }
                />
                {hasPassword && (
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        clearSmtpPassword: !prev.clearSmtpPassword,
                      }))
                    }
                    className="text-xs text-foreground-muted underline underline-offset-2 hover:text-foreground transition-colors duration-150"
                  >
                    {formData.clearSmtpPassword
                      ? 'Keep saved password'
                      : 'Remove saved password'}
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Input
                id="kindle-from-email"
                label="From email"
                type="email"
                placeholder="your-account@gmail.com"
                value={formData.fromEmail}
                onChange={(e) =>
                  setFormData({ ...formData, fromEmail: e.target.value })
                }
                required={formData.enabled}
              />
              <p className="text-xs text-foreground-muted">
                Match your authenticated SMTP address so SPF and DKIM pass without Amazon verification prompts
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <Input
                id="kindle-from-name"
                label="From display name"
                type="text"
                placeholder="Mimirr Library"
                value={formData.fromName}
                onChange={(e) =>
                  setFormData({ ...formData, fromName: e.target.value })
                }
              />

              <div className="space-y-1.5">
                <Input
                  id="kindle-max-mib"
                  label="Maximum book size (MiB)"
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
                  required={formData.enabled}
                />
                <p className="text-xs text-foreground-muted">
                  17 MiB raw is about 23.3 MB Base64 MIME (safe for Gmail&apos;s 25 MB limit). Increase up to 34 MiB for AWS SES or Fastmail.
                </p>
              </div>
            </div>

            <div className="border-t border-border pt-6 space-y-4">
              <div className="flex flex-col sm:flex-row gap-3 items-end">
                <div className="flex-1 w-full">
                  <Input
                    id="kindle-test-recipient"
                    label="Test recipient email"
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
                    ? 'Sending test email'
                    : 'Send test email'}
                </Button>
              </div>

              {smtpTestStatus && (
                <div
                  role="status"
                  className={`flex items-center gap-2 text-sm ${
                    smtpTestStatus.type === 'testing'
                      ? 'text-foreground-secondary'
                      : smtpTestStatus.type === 'success'
                        ? 'text-accent-green'
                        : 'text-accent-red'
                  }`}
                >
                  {smtpTestStatus.type === 'testing' && (
                    <Loader2 size={14} strokeWidth={1.5} className="animate-spin motion-reduce:animate-none shrink-0" />
                  )}
                  <span>{smtpTestStatus.message}</span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Library mount and path mapping</CardTitle>
            <CardDescription>
              Map Bookshelf&apos;s reported file path prefix to Mimirr&apos;s local read-only (<code className="font-mono text-xs">:ro</code>) directory mount.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-1.5">
              <Input
                id="kindle-remote-prefix"
                label="Bookshelf eBook path prefix"
                type="text"
                placeholder="/books or /data/media/books"
                value={formData.bookshelfRemotePathPrefix}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    bookshelfRemotePathPrefix: e.target.value,
                  })
                }
                required={formData.enabled}
              />
              <p className="text-xs text-foreground-muted">
                Root path prefix that your Bookshelf eBook server reports in{' '}
                <code className="font-mono text-xs">/api/v1/bookfile</code>
              </p>
            </div>

            <div className="space-y-1.5">
              <Input
                id="kindle-local-prefix"
                label="Mimirr local mount path"
                type="text"
                placeholder="/books"
                value={formData.mimirrLocalPathPrefix}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    mimirrLocalPathPrefix: e.target.value,
                  })
                }
                required={formData.enabled}
              />
              <p className="text-xs text-foreground-muted">
                Local directory path inside the Mimirr container mounted read-only (
                <code className="font-mono text-xs">:ro</code>) to the same eBook library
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
                  ? 'Checking mount'
                  : 'Verify library mount'}
              </Button>

              {mountTestStatus && (
                <div
                  role="status"
                  className={`flex items-start gap-2 text-sm ${
                    mountTestStatus.type === 'testing'
                      ? 'text-foreground-secondary'
                      : mountTestStatus.type === 'success'
                        ? 'text-accent-green'
                        : 'text-accent-red'
                  }`}
                >
                  {mountTestStatus.type === 'testing' && (
                    <Loader2 size={14} strokeWidth={1.5} className="mt-0.5 animate-spin motion-reduce:animate-none shrink-0" />
                  )}
                  <div className="space-y-1 min-w-0">
                    <p className="break-words">{mountTestStatus.message}</p>
                    {mountTestStatus.sampleFileChecked && (
                      <p className="font-mono text-xs text-foreground-muted break-all">
                        Checked sample file: {mountTestStatus.sampleFileChecked}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {hasUnsavedChanges && (
              <p className="text-xs text-accent-yellow">
                You have unsaved changes
              </p>
            )}

            <Button
              type="submit"
              disabled={saving || !hasUnsavedChanges}
              className="w-full sm:w-auto"
            >
              {saving ? 'Saving' : 'Save Kindle settings'}
            </Button>
          </CardContent>
        </Card>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>Setup notes</CardTitle>
          <CardDescription>
            Recommended setup for personal Kindle delivery
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y divide-border text-sm">
          <div className="pb-4 space-y-1">
            <h4 className="text-sm font-medium text-foreground">
              Gmail app passwords
            </h4>
            <p className="text-xs text-foreground-muted leading-relaxed">
              When using Gmail SMTP, turn on 2-step verification and generate a 16-character Google App Password instead of your primary account password.
            </p>
          </div>
          <div className="py-4 space-y-1">
            <h4 className="text-sm font-medium text-foreground">
              Gmail sent-mail filter
            </h4>
            <p className="text-xs text-foreground-muted leading-relaxed">
              Add a Gmail filter matching{' '}
              <code className="font-mono text-xs px-1.5 py-0.5 rounded bg-background-deep border border-border text-foreground">
                from:me has:attachment
              </code>{' '}
              with action Delete it so outbound book attachments do not fill your Google storage.
            </p>
          </div>
          <div className="pt-4 space-y-1">
            <h4 className="text-sm font-medium text-foreground">
              Read-only pre-flight repair
            </h4>
            <p className="text-xs text-foreground-muted leading-relaxed">
              Your library mount stays strictly read-only (<code className="font-mono text-xs">:ro</code>). Mimirr converts{' '}
              <code className="font-mono text-xs">.azw3</code>, <code className="font-mono text-xs">.mobi</code>, and{' '}
              <code className="font-mono text-xs">.kepub</code> to <code className="font-mono text-xs">.epub</code>, repairs common Amazon{' '}
              <code className="font-mono text-xs">E999</code> UTF-8, XHTML, and cover issues, and downscales oversized images under your MiB limit in temporary storage.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

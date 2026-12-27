'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { logToClient } from '@/lib/utils/client-logger'

interface NotificationSettings {
  discordEnabled: boolean
  discordWebhookUrl: string
  discordBotUsername: string
  discordBotAvatarUrl: string
  notificationTypes: {
    requestApproved: boolean
    requestDeclined: boolean
    requestAvailable: boolean
    requestSubmitted: boolean
    bookshelfError: boolean
  }
  pushEnabled: boolean
  emailEnabled: boolean
  publicUrl: string
  emailAvailable: boolean
  emailFrom: string | null
}

type Message = { type: 'success' | 'error'; text: string } | null

const DEFAULT_SETTINGS: NotificationSettings = {
  discordEnabled: false,
  discordWebhookUrl: '',
  discordBotUsername: 'Mimirr',
  discordBotAvatarUrl: '',
  notificationTypes: {
    requestApproved: true,
    requestDeclined: true,
    requestAvailable: true,
    requestSubmitted: true,
    bookshelfError: true,
  },
  pushEnabled: true,
  emailEnabled: false,
  publicUrl: '',
  emailAvailable: false,
  emailFrom: null,
}

const DISCORD_TYPES: Array<{
  key: keyof NotificationSettings['notificationTypes']
  label: string
  description: string
}> = [
  { key: 'requestSubmitted', label: 'New request', description: 'A reader submits a book request.' },
  { key: 'requestApproved', label: 'Request approved', description: 'An admin or auto-approval approves a request.' },
  { key: 'requestDeclined', label: 'Request declined or cancelled', description: 'An admin declines a request, or a reader cancels one.' },
  { key: 'requestAvailable', label: 'Book downloaded', description: 'Bookshelf finds the downloaded files for a request.' },
  { key: 'bookshelfError', label: 'Problems', description: 'Bookshelf errors, failed Kindle sends, and titles missing from BookLore or Audiobookshelf.' },
]

function Toggle({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
  children,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
  children?: React.ReactNode
}) {
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
      />
      <div>
        <label htmlFor={id} className="block text-sm font-medium text-foreground cursor-pointer">
          {label}
        </label>
        <p className="text-xs text-foreground-muted mt-0.5">{description}</p>
        {children}
      </div>
    </div>
  )
}

export default function NotificationSettingsPage() {
  const [settings, setSettings] = useState<NotificationSettings>(DEFAULT_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingDiscord, setTestingDiscord] = useState(false)
  const [message, setMessage] = useState<Message>(null)

  useEffect(() => {
    async function fetchSettings() {
      try {
        const response = await fetch('/api/settings/notifications')
        if (response.ok) {
          setSettings({ ...DEFAULT_SETTINGS, ...(await response.json()) })
        }
      } catch (error) {
        logToClient('error', 'Failed to fetch notification settings', { error: error instanceof Error ? error.message : error })
      } finally {
        setLoading(false)
      }
    }
    void fetchSettings()
  }, [])

  async function handleSave() {
    setSaving(true)
    setMessage(null)
    try {
      const response = await fetch('/api/settings/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discordEnabled: settings.discordEnabled,
          discordWebhookUrl: settings.discordWebhookUrl,
          discordBotUsername: settings.discordBotUsername,
          discordBotAvatarUrl: settings.discordBotAvatarUrl,
          notificationTypes: settings.notificationTypes,
          pushEnabled: settings.pushEnabled,
          emailEnabled: settings.emailEnabled,
          publicUrl: settings.publicUrl,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || 'Failed to save settings')
      }
      setSettings({ ...DEFAULT_SETTINGS, ...data })
      setMessage({ type: 'success', text: 'Notification settings saved.' })
    } catch (error) {
      setMessage({ type: 'error', text: error instanceof Error ? error.message : 'Failed to save settings' })
    } finally {
      setSaving(false)
    }
  }

  async function handleTestDiscord() {
    setTestingDiscord(true)
    setMessage(null)
    try {
      const response = await fetch('/api/settings/notifications/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: settings.discordWebhookUrl }),
      })
      if (!response.ok) throw new Error('test failed')
      setMessage({ type: 'success', text: 'Test message sent. Check your Discord channel.' })
    } catch {
      setMessage({ type: 'error', text: 'Discord did not accept the test message. Check the webhook URL.' })
    } finally {
      setTestingDiscord(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading notification settings</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Reader and admin alerts</CardTitle>
          <CardDescription>
            Server-wide switches for push and email. Each person picks their own channels under Settings → General,
            and admins can change any account under Users → Alerts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <Toggle
            id="push-enabled"
            label="Push alerts"
            description="Lock screen and desktop banners on browsers and installed apps. Requires HTTPS."
            checked={settings.pushEnabled}
            onChange={(v) => setSettings({ ...settings, pushEnabled: v })}
          />
          <Toggle
            id="email-enabled"
            label="Email alerts"
            description={
              settings.emailAvailable
                ? `Sends from ${settings.emailFrom} using the SMTP login under Kindle settings.`
                : 'Needs an SMTP login first.'
            }
            checked={settings.emailEnabled}
            disabled={!settings.emailAvailable}
            onChange={(v) => setSettings({ ...settings, emailEnabled: v })}
          >
            {!settings.emailAvailable && (
              <Link href="/settings/kindle" className="text-xs text-primary hover:text-primary-hover">
                Set up SMTP in Kindle settings
              </Link>
            )}
          </Toggle>
          <div className="space-y-2">
            <Input
              id="notifications-public-url"
              label="Public Mimirr URL"
              type="url"
              placeholder="https://mimirr.example.org"
              value={settings.publicUrl}
              onChange={(e) => setSettings({ ...settings, publicUrl: e.target.value })}
            />
            <p className="text-xs text-foreground-muted">
              The HTTPS address behind your reverse proxy. Alert emails link here, and push services use it to
              identify this server.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Discord</CardTitle>
          <CardDescription>Post request activity to one Discord channel for admins.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <Toggle
            id="discord-enabled"
            label="Post to Discord"
            description="Uses a channel webhook."
            checked={settings.discordEnabled}
            onChange={(v) => setSettings({ ...settings, discordEnabled: v })}
          />

          <div className="space-y-2">
            <Input
              id="discord-webhook-url"
              label="Webhook URL"
              type="url"
              placeholder="https://discord.com/api/webhooks/"
              value={settings.discordWebhookUrl}
              onChange={(e) => setSettings({ ...settings, discordWebhookUrl: e.target.value })}
            />
            <p className="text-xs text-foreground-muted">
              Create a{' '}
              <a
                href="https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:text-primary-hover"
              >
                webhook
              </a>{' '}
              in your Discord server settings.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Input
              id="discord-bot-username"
              label="Bot name"
              type="text"
              placeholder="Mimirr"
              value={settings.discordBotUsername}
              onChange={(e) => setSettings({ ...settings, discordBotUsername: e.target.value })}
            />
            <Input
              id="discord-bot-avatar-url"
              label="Bot avatar URL"
              type="url"
              placeholder="https://"
              value={settings.discordBotAvatarUrl}
              onChange={(e) => setSettings({ ...settings, discordBotAvatarUrl: e.target.value })}
            />
          </div>

          <div role="group" aria-labelledby="discord-posts-heading" className="space-y-4">
            <h4 id="discord-posts-heading" className="font-mono text-xs text-foreground-muted">
              Posts
            </h4>
            {DISCORD_TYPES.map((type) => (
              <Toggle
                key={type.key}
                id={`discord-${type.key}`}
                label={type.label}
                description={type.description}
                checked={settings.notificationTypes[type.key]}
                onChange={(v) =>
                  setSettings({
                    ...settings,
                    notificationTypes: { ...settings.notificationTypes, [type.key]: v },
                  })
                }
              />
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleTestDiscord}
            disabled={!settings.discordEnabled || !settings.discordWebhookUrl || testingDiscord}
          >
            {testingDiscord ? 'Sending' : 'Send test message'}
          </Button>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-4">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? 'Saving' : 'Save settings'}
        </Button>
        {message && (
          <p role="status" className={`text-sm ${message.type === 'success' ? 'text-accent-green' : 'text-accent-red'}`}>
            {message.text}
          </p>
        )}
      </div>
    </div>
  )
}

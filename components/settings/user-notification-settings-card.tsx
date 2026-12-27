'use client'

import { useCallback, useEffect, useState } from 'react'
import { Share } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { logToClient } from '@/lib/utils/client-logger'
import {
  PUSH_CHANGED_EVENT,
  getCurrentSubscription,
  getPushSupport,
  getThisDeviceId,
  isBraveBrowser,
  subscribeThisDevice,
  unsubscribeThisDevice,
  type PushSupport,
} from '@/lib/client/push'
import {
  FeedbackLine,
  NotificationDeviceList,
  NotificationRulesFields,
  type NotificationAccount,
  type NotificationRules,
} from '@/components/settings/notification-rules-fields'

type Feedback = { type: 'success' | 'error'; text: string } | null

/**
 * User Notification Preferences: channel routing, granular alert rules,
 * and registered push devices for the signed-in account.
 */
export function UserNotificationSettingsCard() {
  const [account, setAccount] = useState<NotificationAccount | null>(null)
  const [support, setSupport] = useState<PushSupport | null>(null)
  const [isBrave, setIsBrave] = useState(false)
  const [deviceOn, setDeviceOn] = useState(false)
  const [thisDeviceId, setThisDeviceId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [busyDeviceId, setBusyDeviceId] = useState<number | null>(null)
  const [savingRules, setSavingRules] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/user/notifications')
      if (!response.ok) throw new Error('Failed to load notification settings')
      const data = (await response.json()) as { account: NotificationAccount }
      const pushSupport = getPushSupport()
      const [subscription, brave] = await Promise.all([getCurrentSubscription(), isBraveBrowser()])
      const deviceId = getThisDeviceId()

      setAccount(data.account)
      setSupport(pushSupport)
      setIsBrave(brave)
      setThisDeviceId(deviceId)
      setDeviceOn(
        Boolean(
          subscription &&
            pushSupport.state === 'ready' &&
            pushSupport.permission === 'granted' &&
            deviceId &&
            data.account.devices.some((d) => d.id === deviceId)
        )
      )
    } catch (error) {
      logToClient('error', 'Failed to load notification settings', {
        error: error instanceof Error ? error.message : error,
      })
      setFeedback({ type: 'error', text: 'Could not load alert settings.' })
    }
  }, [])

  useEffect(() => {
    void load()
    const handlePushChanged = () => {
      void load()
    }
    window.addEventListener(PUSH_CHANGED_EVENT, handlePushChanged)
    return () => window.removeEventListener(PUSH_CHANGED_EVENT, handlePushChanged)
  }, [load])

  async function handleEnableDevice() {
    setBusy(true)
    setFeedback(null)
    try {
      const result = await subscribeThisDevice()
      setFeedback(
        result.ok
          ? { type: 'success', text: 'Push alerts are on for this device.' }
          : { type: 'error', text: result.error }
      )
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Could not turn on push alerts.',
      })
    } finally {
      setBusy(false)
      await load()
    }
  }

  async function handleTestDevice(id: number) {
    setBusyDeviceId(id)
    setFeedback(null)
    try {
      const response = await fetch('/api/notifications/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const data = await response.json().catch(() => ({}))
      setFeedback(
        response.ok
          ? { type: 'success', text: 'Test alert sent. It can take a few seconds to arrive.' }
          : { type: 'error', text: data.error || 'Test alert failed.' }
      )
    } finally {
      setBusyDeviceId(null)
      await load()
    }
  }

  async function handleRemoveDevice(id: number) {
    setBusyDeviceId(id)
    setFeedback(null)
    try {
      if (id === thisDeviceId) {
        await unsubscribeThisDevice()
        setFeedback({ type: 'success', text: 'Push alerts are off for this device.' })
      } else {
        await fetch('/api/notifications/push/subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        })
      }
    } finally {
      setBusyDeviceId(null)
      await load()
    }
  }

  async function handleRuleChange(key: keyof NotificationRules, value: boolean) {
    if (!account) return
    const previous = account
    setAccount({ ...account, rules: { ...account.rules, [key]: value } })
    setSavingRules(true)
    setFeedback(null)
    try {
      const response = await fetch('/api/user/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      })
      if (!response.ok) throw new Error('save failed')
      const data = (await response.json()) as { account: NotificationAccount }
      setAccount(data.account)
    } catch {
      setAccount(previous)
      setFeedback({ type: 'error', text: 'Could not save that change.' })
    } finally {
      setSavingRules(false)
    }
  }

  return (
    <Card id="notifications" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Alerts</CardTitle>
        <CardDescription>
          Choose where Mimirr reaches you and which book, Kindle, and library events send an alert
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {!account || !support ? (
          <p className="text-sm text-foreground-muted">Loading alert settings</p>
        ) : (
          <>
            <NotificationRulesFields
              idPrefix="self"
              rules={account.rules}
              server={account.server}
              role={account.role}
              email={account.email}
              deviceCount={account.devices.length}
              disabled={savingRules}
              onChange={handleRuleChange}
            />

            <section className="border-t border-border pt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-medium text-foreground">Push devices</h4>
                  <p className="text-xs text-foreground-muted mt-0.5">
                    Browsers and installed Home Screen apps linked to your account
                  </p>
                </div>
                {account.server.pushEnabled &&
                  support.state === 'ready' &&
                  support.permission !== 'denied' &&
                  !deviceOn && (
                    <Button type="button" variant="secondary" size="sm" onClick={handleEnableDevice} disabled={busy}>
                      {busy ? 'Turning on' : 'Turn on push on this device'}
                    </Button>
                  )}
              </div>

              <DeviceGuidance
                support={support}
                serverPushEnabled={account.server.pushEnabled}
                showBraveNote={isBrave && !deviceOn}
              />

              <NotificationDeviceList
                devices={account.devices}
                currentDeviceId={thisDeviceId}
                busyId={busyDeviceId}
                onRemove={handleRemoveDevice}
                onTest={handleTestDevice}
              />
            </section>
          </>
        )}
        <FeedbackLine feedback={feedback} />
      </CardContent>
    </Card>
  )
}

function DeviceGuidance({
  support,
  serverPushEnabled,
  showBraveNote = false,
}: {
  support: PushSupport
  serverPushEnabled: boolean
  showBraveNote?: boolean
}) {
  if (!serverPushEnabled) {
    return <p className="text-xs text-foreground-muted">An admin turned off push alerts for this server</p>
  }

  if (support.state === 'ios-browser') {
    return (
      <div className="rounded-lg border border-border bg-background-deep p-4 space-y-3">
        <p className="text-sm text-foreground">
          On iPhone and iPad, push alerts work only from the Home Screen app
        </p>
        <ol className="space-y-2 text-sm text-foreground-secondary">
          <li className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-foreground-muted">1</span>
            Tap
            <Share size={14} strokeWidth={1.5} aria-label="Share" className="text-foreground" />
            Share in Safari
          </li>
          <li className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-foreground-muted">2</span>
            Tap Add to Home Screen
          </li>
          <li className="flex items-center gap-2">
            <span className="font-mono text-[11px] text-foreground-muted">3</span>
            Open Mimirr from the Home Screen and come back here
          </li>
        </ol>
        <p className="text-xs text-foreground-muted">Email and inbox alerts work in the meantime</p>
      </div>
    )
  }

  if (support.state === 'insecure') {
    return (
      <p className="text-xs text-foreground-muted">
        Push alerts need HTTPS. Open Mimirr through its HTTPS address to turn them on. Email and inbox alerts
        still work.
      </p>
    )
  }

  if (support.state === 'unsupported') {
    return <p className="text-xs text-foreground-muted">This browser does not support push alerts</p>
  }

  if (support.permission === 'denied') {
    return (
      <p className="text-xs text-foreground-muted">
        Notifications are blocked for Mimirr in this browser. Allow them in the site or system settings, then
        reload this page.
      </p>
    )
  }

  if (showBraveNote) {
    return (
      <p className="text-xs text-foreground-muted">
        In Brave, push alerts require{' '}
        <span className="text-foreground-secondary">Use Google services for push messaging</span> turned on in{' '}
        <span className="font-mono text-foreground-secondary">brave://settings/privacy</span>, followed by a Brave
        relaunch.
      </p>
    )
  }

  return null
}

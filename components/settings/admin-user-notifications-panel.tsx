'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  FeedbackLine,
  NotificationDeviceList,
  NotificationRulesFields,
  type NotificationAccount,
  type NotificationRules,
} from '@/components/settings/notification-rules-fields'

type Feedback = { type: 'success' | 'error'; text: string } | null

/**
 * Admin User Notification Controls: view and change every alert setting on
 * another account, remove its devices, and send it a test alert.
 */
export function AdminUserNotificationsPanel({
  userId,
  userRole,
}: {
  userId: number
  userRole?: 'admin' | 'user'
}) {
  const [account, setAccount] = useState<NotificationAccount | null>(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [busyDeviceId, setBusyDeviceId] = useState<number | null>(null)
  const [feedback, setFeedback] = useState<Feedback>(null)

  const load = useCallback(async () => {
    const response = await fetch(`/api/users/${userId}/notifications`)
    const data = await response.json().catch(() => ({}))
    if (!response.ok) {
      setFeedback({ type: 'error', text: data.error || 'Could not load alert settings.' })
      return
    }
    setAccount(data.account)
  }, [userId])

  useEffect(() => {
    void load()
  }, [load, userRole])

  async function handleRuleChange(key: keyof NotificationRules, value: boolean) {
    if (!account) return
    const previous = account
    setAccount({ ...account, rules: { ...account.rules, [key]: value } })
    setSaving(true)
    setFeedback(null)
    try {
      const response = await fetch(`/api/users/${userId}/notifications`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'save failed')
      setAccount(data.account)
    } catch {
      setAccount(previous)
      setFeedback({ type: 'error', text: 'Could not save that change.' })
    } finally {
      setSaving(false)
    }
  }

  async function handleRemoveDevice(deviceId: number) {
    setBusyDeviceId(deviceId)
    setFeedback(null)
    try {
      const response = await fetch(`/api/users/${userId}/notifications`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setFeedback({ type: 'error', text: data.error || 'Could not remove that device.' })
        return
      }
      setAccount(data.account)
    } finally {
      setBusyDeviceId(null)
    }
  }

  async function handleTest() {
    setTesting(true)
    setFeedback(null)
    try {
      const response = await fetch(`/api/users/${userId}/notifications`, { method: 'POST' })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        setFeedback({ type: 'error', text: data.error || 'Test alert failed.' })
        return
      }
      const result = data.result as {
        inApp: boolean
        push: { sent: number; devices: number } | null
        email: 'sent' | 'failed' | null
      }
      const parts = [
        result.inApp ? 'inbox' : null,
        result.push && result.push.sent > 0
          ? `${result.push.sent} of ${result.push.devices} device${result.push.devices === 1 ? '' : 's'}`
          : null,
        result.email === 'sent' ? 'email' : null,
      ].filter(Boolean)
      setFeedback(
        parts.length > 0
          ? { type: 'success', text: `Test alert sent to ${parts.join(', ')}.` }
          : { type: 'error', text: 'No channel accepted the test alert.' }
      )
      await load()
    } finally {
      setTesting(false)
    }
  }

  if (!account) {
    return (
      <div className="py-2">
        {feedback ? (
          <FeedbackLine feedback={feedback} />
        ) : (
          <p className="text-sm text-foreground-muted">Loading alert settings</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <NotificationRulesFields
        idPrefix={`user-${userId}`}
        rules={account.rules}
        server={account.server}
        role={account.role}
        email={account.email}
        deviceCount={account.devices.length}
        disabled={saving}
        onChange={handleRuleChange}
      />

      <div className="border-t border-border pt-6 space-y-3">
        <div>
          <h4 className="text-sm font-medium text-foreground">Push devices</h4>
          <p className="text-xs text-foreground-muted mt-0.5">
            Only the account owner can link a device, because each device grants permission locally
          </p>
        </div>
        <NotificationDeviceList devices={account.devices} busyId={busyDeviceId} onRemove={handleRemoveDevice} />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={handleTest} disabled={testing}>
          {testing ? 'Sending' : 'Send test alert'}
        </Button>
        <FeedbackLine feedback={feedback} />
      </div>
    </div>
  )
}

'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, Share, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  PUSH_CHANGED_EVENT,
  getCurrentSubscription,
  getPushSupport,
  getThisDeviceId,
  subscribeThisDevice,
} from '@/lib/client/push'

const DISMISS_DAYS = 30
const dismissKey = (userId: number) => `mimirr:push-opt-in-dismissed:${userId}`

type Mode = 'hidden' | 'offer' | 'ios' | 'brave' | 'done'

export interface SessionPushInfo {
  serverEnabled: boolean
  userEnabled: boolean
  deviceIds: number[]
}

interface PushOptInPromptProps {
  userId: number
  initialPush?: SessionPushInfo | null
}

function recentlyDismissed(userId: number): boolean {
  const raw = window.localStorage.getItem(dismissKey(userId))
  const at = raw ? Number(raw) : 0
  return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000
}

/**
 * App-open push alert banner. Detects unlinked devices on mount and when
 * subscriptions change, keeping zero layout shift when initialPush is passed.
 */
export function PushOptInPrompt({ userId, initialPush }: PushOptInPromptProps) {
  const [mode, setMode] = useState<Mode>('hidden')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const initialRef = useRef(initialPush)

  const evaluate = useCallback(
    async (useFreshFetch: boolean) => {
      if (recentlyDismissed(userId)) {
        setMode('hidden')
        return
      }

      let pushInfo = !useFreshFetch ? initialRef.current ?? null : null
      if (!pushInfo) {
        try {
          const response = await fetch('/api/user/notifications')
          if (!response.ok) return
          const data = (await response.json()) as {
            account?: {
              server?: { pushEnabled?: boolean }
              rules?: { pushEnabled?: boolean }
              devices?: Array<{ id: number }>
            }
          }
          if (data.account) {
            pushInfo = {
              serverEnabled: data.account.server?.pushEnabled !== false,
              userEnabled: data.account.rules?.pushEnabled !== false,
              deviceIds: (data.account.devices ?? []).map((d) => d.id),
            }
          }
        } catch {
          return
        }
      }

      if (!pushInfo || !pushInfo.serverEnabled || !pushInfo.userEnabled) {
        setMode('hidden')
        return
      }

      const support = getPushSupport()
      if (support.state === 'ios-browser') {
        setMode('ios')
        return
      }
      if (support.state !== 'ready' || support.permission === 'denied') {
        setMode('hidden')
        return
      }

      const [subscription, deviceId] = await Promise.all([
        getCurrentSubscription(),
        Promise.resolve(getThisDeviceId()),
      ])
      const isLinked = Boolean(subscription && deviceId && pushInfo.deviceIds.includes(deviceId))
      setMode(isLinked ? 'hidden' : 'offer')
    },
    [userId]
  )

  useEffect(() => {
    void evaluate(false)
    const handlePushChanged = () => {
      void evaluate(true)
    }
    window.addEventListener(PUSH_CHANGED_EVENT, handlePushChanged)
    return () => window.removeEventListener(PUSH_CHANGED_EVENT, handlePushChanged)
  }, [evaluate])

  function dismiss() {
    window.localStorage.setItem(dismissKey(userId), String(Date.now()))
    setMode('hidden')
  }

  async function enable() {
    setBusy(true)
    setError('')
    const result = await subscribeThisDevice().catch((e: unknown) => ({
      ok: false as const,
      error: e instanceof Error ? e.message : 'Could not turn on alerts.',
    }))
    setBusy(false)
    if (result.ok) {
      setMode('done')
    } else if ('reason' in result && result.reason === 'brave-push-disabled') {
      setMode('brave')
    } else {
      setError(result.error)
    }
  }

  if (mode === 'hidden') return null

  return (
    <div role="region" aria-label="Push alert setup" className="border-b border-border bg-background-card">
      <div className="w-full max-w-[1440px] mx-auto px-6 md:px-8 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0 sm:flex-1">
          <Bell size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-foreground-muted" />
          <div className="min-w-0 flex-1">
            {mode === 'done' ? (
              <p className="text-sm text-foreground">Push alerts are on for this device</p>
            ) : mode === 'ios' ? (
              <p className="text-sm text-foreground-secondary">
                For lock-screen alerts on iPhone or iPad, tap{' '}
                <Share size={14} strokeWidth={1.5} aria-label="Share" className="inline-block mx-0.5 -mt-0.5 text-foreground" />{' '}
                Share, choose Add to Home Screen, and open Mimirr from there
              </p>
            ) : mode === 'brave' ? (
              <div className="space-y-1">
                <p className="text-sm text-foreground">
                  Brave blocks push alerts until Google push messaging is turned on
                </p>
                <p className="text-xs text-foreground-secondary">
                  Open <span className="font-mono text-foreground">brave://settings/privacy</span>, turn on{' '}
                  <span className="text-foreground">Use Google services for push messaging</span>, relaunch Brave, and
                  try again. Email and inbox alerts still work.
                </p>
              </div>
            ) : (
              <div>
                <p className="text-sm text-foreground">
                  Turn on push alerts on this device to hear when requested books are ready
                </p>
                {error && <p className="text-xs text-accent-red mt-1">{error}</p>}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-7 sm:pl-0">
          {mode === 'offer' && (
            <>
              <Button type="button" variant="secondary" size="sm" onClick={enable} disabled={busy}>
                {busy ? 'Turning on' : 'Turn on push alerts'}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={dismiss} disabled={busy}>
                Not now
              </Button>
            </>
          )}
          {(mode === 'ios' || mode === 'brave') && (
            <Button type="button" size="sm" variant="ghost" onClick={dismiss}>
              Not now
            </Button>
          )}
          {mode === 'done' && (
            <button
              type="button"
              onClick={() => setMode('hidden')}
              aria-label="Dismiss"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-foreground-muted hover:text-foreground hover:bg-background-hover transition-colors duration-150 ease-unslop"
            >
              <X size={16} strokeWidth={1.5} />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

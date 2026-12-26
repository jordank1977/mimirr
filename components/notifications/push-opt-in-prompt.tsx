'use client'

import { useEffect, useState } from 'react'
import { BellRing, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getCurrentSubscription, getPushSupport, subscribeThisDevice } from '@/lib/client/push'

const DISMISS_KEY = 'mimirr:push-prompt-dismissed-at'
const DISMISS_DAYS = 30

type Mode = 'hidden' | 'offer' | 'ios' | 'done'

function recentlyDismissed(): boolean {
  const raw = window.localStorage.getItem(DISMISS_KEY)
  const at = raw ? Number(raw) : 0
  return Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000
}

/**
 * Quiet post-request opt-in. Asks for push permission only after the reader taps
 * the button, and stays hidden for 30 days after "Not now".
 */
export function PushOptInPrompt() {
  const [mode, setMode] = useState<Mode>('hidden')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function decide() {
      if (recentlyDismissed()) return
      const support = getPushSupport()
      if (support.state === 'ios-browser') {
        if (!cancelled) setMode('ios')
        return
      }
      if (support.state !== 'ready' || support.permission !== 'default') return
      if (await getCurrentSubscription()) return
      const keyResponse = await fetch('/api/notifications/push/public-key').catch(() => null)
      const data = keyResponse?.ok ? await keyResponse.json() : null
      if (!cancelled && data?.pushEnabled) setMode('offer')
    }
    void decide()
    return () => {
      cancelled = true
    }
  }, [])

  function dismiss() {
    window.localStorage.setItem(DISMISS_KEY, String(Date.now()))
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
    if (result.ok) setMode('done')
    else setError(result.error)
  }

  if (mode === 'hidden') return null

  return (
    <div className="rounded-xl border border-border bg-background-card px-4 py-3">
      <div className="flex items-start gap-3">
        <BellRing size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-primary" />
        <div className="flex-1 min-w-0 space-y-2">
          {mode === 'done' ? (
            <p className="text-sm text-foreground">Alerts are on. Mimirr will tell you when this book is ready.</p>
          ) : mode === 'ios' ? (
            <p className="text-sm text-foreground-secondary">
              Want a lock screen alert when this book is ready? Add Mimirr to your Home Screen from the Share menu,
              then turn on alerts in Settings.
            </p>
          ) : (
            <>
              <p className="text-sm text-foreground">Get an alert on this device when this book is ready?</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={enable} disabled={busy}>
                  {busy ? 'Turning on' : 'Turn on alerts'}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={dismiss} disabled={busy}>
                  Not now
                </Button>
              </div>
              {error && <p className="text-xs text-accent-red">{error}</p>}
            </>
          )}
        </div>
        {mode !== 'offer' && (
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss"
            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-foreground-muted hover:text-foreground hover:bg-background-hover transition-colors duration-150 ease-unslop"
          >
            <X size={14} strokeWidth={1.5} />
          </button>
        )}
      </div>
    </div>
  )
}

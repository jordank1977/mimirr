'use client'

/**
 * Browser-side Web Push helpers shared by the header bell, logout, the
 * User Notification Preferences card, and the post-request opt-in prompt.
 */

export type PushSupport =
  | { state: 'unsupported' }
  | { state: 'insecure' }
  | { state: 'ios-browser' }
  | { state: 'ready'; permission: NotificationPermission }

export type PushSubscribeFailureReason = 'brave-push-disabled' | 'push-service-unreachable'

export type PushSubscribeResult =
  | { ok: true }
  | { ok: false; error: string; reason?: PushSubscribeFailureReason }

type BadgeNavigator = Navigator & {
  setAppBadge?: (count?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

type BraveNavigator = Navigator & {
  brave?: {
    isBrave?: () => Promise<boolean>
  }
}

export const PUSH_CHANGED_EVENT = 'mimirr:push-changed'
const DEVICE_ID_KEY = 'mimirr:push-device-id'

/**
 * Server ID of this browser's registered push device, if any.
 */
export function getThisDeviceId(): number | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(DEVICE_ID_KEY)
  const id = raw ? Number.parseInt(raw, 10) : NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (/Macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
  )
}

export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false
  const nav = navigator as Navigator & { standalone?: boolean }
  return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true
}

export async function isBraveBrowser(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false
  try {
    const brave = (navigator as BraveNavigator).brave
    return typeof brave?.isBrave === 'function' ? Boolean(await brave.isBrave()) : false
  } catch {
    return false
  }
}

export function getPushSupport(): PushSupport {
  if (typeof window === 'undefined') return { state: 'unsupported' }
  if (isIosDevice() && !isStandaloneApp()) return { state: 'ios-browser' }
  if (!window.isSecureContext) return { state: 'insecure' }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { state: 'unsupported' }
  }
  return { state: 'ready', permission: Notification.permission }
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) {
    return null
  }
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  } catch {
    return null
  }
}

export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null
  try {
    const registration = await navigator.serviceWorker.getRegistration('/')
    return (await registration?.pushManager.getSubscription()) ?? null
  } catch {
    return null
  }
}

function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const raw = atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'))
  const output = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i)
  return output
}

function sameKey(existing: ArrayBuffer | null | undefined, wanted: Uint8Array): boolean {
  if (!existing) return false
  const current = new Uint8Array(existing)
  return current.length === wanted.length && current.every((b, i) => b === wanted[i])
}

function announceChange() {
  window.dispatchEvent(new Event(PUSH_CHANGED_EVENT))
}

/**
 * Ask for permission (must run inside a click handler), subscribe this browser,
 * and register it on the signed-in account.
 */
export async function subscribeThisDevice(): Promise<PushSubscribeResult> {
  const support = getPushSupport()
  if (support.state === 'ios-browser') {
    return { ok: false, error: 'Add Mimirr to your Home Screen first, then open it from there.' }
  }
  if (support.state === 'insecure') {
    return { ok: false, error: 'Push alerts need Mimirr to load over HTTPS.' }
  }
  if (support.state === 'unsupported') {
    return { ok: false, error: 'This browser does not support push alerts.' }
  }

  // Request permission first so the browser still sees the original tap
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    return {
      ok: false,
      error:
        permission === 'denied'
          ? 'Notifications are blocked for Mimirr. Allow them in your browser or system settings, then try again.'
          : 'Notification permission was not granted.',
    }
  }

  const registration = (await registerServiceWorker()) && (await navigator.serviceWorker.ready)
  if (!registration) {
    return { ok: false, error: 'The Mimirr service worker could not start.' }
  }

  const keyResponse = await fetch('/api/notifications/push/public-key')
  if (!keyResponse.ok) {
    return { ok: false, error: 'Could not load the server push key.' }
  }
  const { publicKey, pushEnabled } = (await keyResponse.json()) as { publicKey: string; pushEnabled: boolean }
  if (!pushEnabled) {
    return { ok: false, error: 'An admin turned off push alerts for this server.' }
  }
  const applicationServerKey = base64UrlToUint8Array(publicKey)

  let subscription = await registration.pushManager.getSubscription()
  if (subscription && !sameKey(subscription.options.applicationServerKey, applicationServerKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
    } catch {
      if (await isBraveBrowser()) {
        return {
          ok: false,
          reason: 'brave-push-disabled',
          error:
            'Brave blocks push alerts by default. Open brave://settings/privacy, turn on "Use Google services for push messaging", relaunch Brave, and try again.',
        }
      }
      return {
        ok: false,
        reason: 'push-service-unreachable',
        error:
          'This browser could not reach its push service. Try another browser, or use email and inbox alerts on this device.',
      }
    }
  }

  const json = subscription.toJSON()
  const response = await fetch('/api/notifications/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
      appOrigin: window.location.origin,
      standalone: isStandaloneApp(),
    }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    return { ok: false, error: data.error || 'Could not register this device.' }
  }
  const saved = (await response.json().catch(() => ({}))) as { id?: number }
  if (saved.id) window.localStorage.setItem(DEVICE_ID_KEY, String(saved.id))

  announceChange()
  return { ok: true }
}

/**
 * Remove this browser's push subscription locally and from the account.
 */
export async function unsubscribeThisDevice(): Promise<void> {
  window.localStorage.removeItem(DEVICE_ID_KEY)
  const subscription = await getCurrentSubscription()
  if (!subscription) return
  const endpoint = subscription.endpoint
  await subscription.unsubscribe().catch(() => undefined)
  await fetch('/api/notifications/push/subscribe', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  }).catch(() => undefined)
  announceChange()
}

export function setAppBadgeCount(count: number): void {
  const nav = navigator as BadgeNavigator
  try {
    if (count > 0) void nav.setAppBadge?.(count)?.catch(() => undefined)
    else void nav.clearAppBadge?.()?.catch(() => undefined)
  } catch {
    // Badging API unsupported
  }
}

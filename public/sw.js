/* Mimirr service worker: push alerts and app badges only. No offline caching. */

const DEFAULT_ICON = '/icon-192.png'
const DEFAULT_BADGE = '/badge-96.png'
const DEFAULT_PATH = '/requests'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

function parsePayload(event) {
  if (!event.data) return {}
  try {
    return event.data.json()
  } catch (err) {
    return { notification: { title: 'Mimirr', body: event.data.text() } }
  }
}

function broadcast(message) {
  return self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clients) => {
      clients.forEach((client) => client.postMessage(message))
    })
}

function updateAppBadge(count) {
  const nav = self.navigator
  if (typeof count !== 'number' || !nav) return Promise.resolve()
  try {
    if (count > 0 && nav.setAppBadge) return nav.setAppBadge(count).catch(() => undefined)
    if (count === 0 && nav.clearAppBadge) return nav.clearAppBadge().catch(() => undefined)
  } catch (err) {
    // Badging API not available in this browser
  }
  return Promise.resolve()
}

// Chrome, Edge, Firefox, Android, and iOS 16.4-18.3 render the Declarative Web Push
// envelope here. Safari 18.4+ renders it natively without waking this worker.
self.addEventListener('push', (event) => {
  const payload = parsePayload(event)
  const n = payload.notification || payload
  const data = n.data || {}
  const title = n.title || 'Mimirr'
  const options = {
    body: n.body || '',
    icon: n.icon || DEFAULT_ICON,
    badge: n.badge || DEFAULT_BADGE,
    lang: n.lang || 'en',
    dir: n.dir || 'auto',
    data: { url: n.navigate || data.path || DEFAULT_PATH, type: data.type || null },
  }
  if (n.tag) {
    options.tag = n.tag
    options.renotify = true
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      updateAppBadge(payload.app_badge),
      broadcast({ type: 'mimirr:notification' }),
    ])
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const rawUrl = (event.notification.data && event.notification.data.url) || DEFAULT_PATH
  const target = new URL(rawUrl, self.location.origin)

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        if (new URL(client.url).origin === target.origin && 'focus' in client) {
          await client.focus()
          if ('navigate' in client && client.url !== target.href) {
            try {
              await client.navigate(target.href)
            } catch (err) {
              // Uncontrolled clients cannot be navigated; focus is enough
            }
          }
          return
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(target.href)
      }
    })()
  )
})

function base64UrlToUint8Array(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const output = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i)
  return output
}

// Browsers rotate push tokens occasionally; re-register silently so alerts keep arriving.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const keyResponse = await fetch('/api/notifications/push/public-key', { credentials: 'include' })
      if (!keyResponse.ok) return
      const { publicKey } = await keyResponse.json()
      const subscription = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(publicKey),
      })
      const json = subscription.toJSON()
      await fetch('/api/notifications/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          appOrigin: self.location.origin,
        }),
      })
    })().catch(() => undefined)
  )
})

import crypto from 'crypto'
import { eq, inArray } from 'drizzle-orm'
import { db, notificationSettings, pushSubscriptions, settings, users } from '@/lib/db'
import type { PushSubscriptionRow } from '@/lib/db/schema'
import { decrypt, encrypt } from '@/lib/crypto'
import { logger } from '@/lib/utils/logger'

/**
 * Web Push Engine — zero-dependency RFC 8291 (aes128gcm) payload encryption,
 * RFC 8292 VAPID (ES256) authentication, and Declarative Web Push (RFC 8030
 * `web_push: 8030`) payloads that Safari 18.4+ renders natively while every
 * other browser renders them through `public/sw.js`.
 */

const VAPID_SETTING_KEYS = {
  publicKey: 'vapid_public_key',
  privateKey: 'vapid_private_key',
} as const

const PUSH_TIMEOUT_MS = 8_000
const PUSH_TTL_SECONDS = 3 * 24 * 60 * 60
const RECORD_SIZE = 4096
const MAX_BODY_CHARS = 240
const TOPIC_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

export interface VapidKeys {
  publicKey: string
  privateKeyPem: string
}

export interface PushMessage {
  title: string
  body: string
  path: string
  type: string
  tag?: string
  badgeCount?: number
}

export type PushSendOutcome = 'sent' | 'gone' | 'failed'

const globalForPush = globalThis as unknown as {
  __mimirrVapidKeys?: VapidKeys
  __mimirrVapidKeysPromise?: Promise<VapidKeys>
}

function concat(...parts: Uint8Array[]): Buffer {
  return Buffer.concat(parts.map((p) => Buffer.from(p)))
}

function hkdf(ikm: Buffer, salt: Buffer, info: Buffer, length: number): Buffer {
  return Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, length))
}

function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  })
  const jwk = publicKey.export({ format: 'jwk' })
  if (!jwk.x || !jwk.y) {
    throw new Error('Failed to export VAPID public key coordinates')
  }
  const rawPublic = concat(
    Buffer.from([0x04]),
    Buffer.from(jwk.x, 'base64url'),
    Buffer.from(jwk.y, 'base64url')
  )
  return {
    publicKey: rawPublic.toString('base64url'),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  }
}

async function upsertSetting(key: string, value: string): Promise<void> {
  const now = new Date()
  await db
    .insert(settings)
    .values({ key, value, category: 'notifications', updatedAt: now })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: now } })
}

async function loadOrCreateVapidKeys(): Promise<VapidKeys> {
  const rows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, [VAPID_SETTING_KEYS.publicKey, VAPID_SETTING_KEYS.privateKey]))

  const map = new Map(rows.map((r) => [r.key, r.value]))
  const storedPublic = map.get(VAPID_SETTING_KEYS.publicKey) ?? ''
  const storedPrivate = map.get(VAPID_SETTING_KEYS.privateKey) ?? ''
  const privateKeyPem = storedPrivate ? decrypt(storedPrivate) : ''

  if (storedPublic && privateKeyPem) {
    return { publicKey: storedPublic, privateKeyPem }
  }

  if (storedPublic && !privateKeyPem) {
    logger.warn(
      'Stored VAPID private key could not be decrypted; generating a new key pair. Existing devices must re-enable push alerts.'
    )
    await db.delete(pushSubscriptions)
  }

  const keys = generateVapidKeys()
  await upsertSetting(VAPID_SETTING_KEYS.publicKey, keys.publicKey)
  await upsertSetting(VAPID_SETTING_KEYS.privateKey, encrypt(keys.privateKeyPem))
  logger.info('Generated new VAPID key pair for Web Push')
  return keys
}

/**
 * Return the server VAPID key pair, generating and encrypting it on first use.
 */
export async function getVapidKeys(): Promise<VapidKeys> {
  if (globalForPush.__mimirrVapidKeys) return globalForPush.__mimirrVapidKeys
  if (!globalForPush.__mimirrVapidKeysPromise) {
    globalForPush.__mimirrVapidKeysPromise = loadOrCreateVapidKeys()
      .then((keys) => {
        globalForPush.__mimirrVapidKeys = keys
        return keys
      })
      .finally(() => {
        globalForPush.__mimirrVapidKeysPromise = undefined
      })
  }
  return globalForPush.__mimirrVapidKeysPromise
}

/**
 * RFC 8291 aes128gcm payload encryption for a single push subscription.
 */
export function encryptPushPayload(
  plaintext: Buffer,
  p256dhBase64Url: string,
  authBase64Url: string
): Buffer {
  const uaPublic = Buffer.from(p256dhBase64Url, 'base64url')
  const authSecret = Buffer.from(authBase64Url, 'base64url')
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscription p256dh key')
  }
  if (authSecret.length < 16) {
    throw new Error('Invalid subscription auth secret')
  }

  const ecdh = crypto.createECDH('prime256v1')
  ecdh.generateKeys()
  const asPublic = ecdh.getPublicKey()
  const sharedSecret = ecdh.computeSecret(uaPublic)

  const keyInfo = concat(Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic)
  const ikm = hkdf(sharedSecret, authSecret, keyInfo, 32)

  const salt = crypto.randomBytes(16)
  const cek = hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0', 'utf8'), 16)
  const nonce = hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0', 'utf8'), 12)

  // Single final record: plaintext followed by the 0x02 last-record delimiter
  const padded = concat(plaintext, Buffer.from([0x02]))
  if (padded.length + 16 > RECORD_SIZE) {
    throw new Error('Push payload exceeds the 4 KB record limit')
  }

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce)
  const ciphertext = concat(cipher.update(padded), cipher.final(), cipher.getAuthTag())

  const recordSize = Buffer.alloc(4)
  recordSize.writeUInt32BE(RECORD_SIZE, 0)

  return concat(salt, recordSize, Buffer.from([asPublic.length]), asPublic, ciphertext)
}

/**
 * RFC 8292 VAPID Authorization header value for a push service endpoint.
 */
export function buildVapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  subject: string
): string {
  const audience = new URL(endpoint).origin
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url')
  const claims = Buffer.from(
    JSON.stringify({
      aud: audience,
      exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
      sub: subject,
    })
  ).toString('base64url')
  const signingInput = `${header}.${claims}`
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: keys.privateKeyPem,
    dsaEncoding: 'ieee-p1363',
  })
  return `vapid t=${signingInput}.${signature.toString('base64url')}, k=${keys.publicKey}`
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/**
 * Build the Declarative Web Push JSON envelope. Safari 18.4+ displays it without
 * waking the service worker; every other browser hands it to `public/sw.js`.
 */
export function buildDeclarativePayload(message: PushMessage, origin: string): string {
  const base = origin.replace(/\/+$/, '')
  const path = message.path.startsWith('/') ? message.path : `/${message.path}`
  const payload: Record<string, unknown> = {
    web_push: 8030,
    notification: {
      title: truncate(message.title, 80),
      body: truncate(message.body, MAX_BODY_CHARS),
      navigate: `${base}${path}`,
      lang: 'en',
      dir: 'auto',
      silent: false,
      icon: `${base}/icon-192.png`,
      badge: `${base}/badge-96.png`,
      ...(message.tag ? { tag: message.tag } : {}),
      data: { path, type: message.type },
    },
  }
  if (typeof message.badgeCount === 'number' && message.badgeCount >= 0) {
    payload.app_badge = message.badgeCount
  }
  return JSON.stringify(payload)
}

async function getVapidSubject(): Promise<string> {
  const settingsRow = await db
    .select({ publicUrl: notificationSettings.publicUrl })
    .from(notificationSettings)
    .where(eq(notificationSettings.id, 1))
    .limit(1)
  const publicUrl = settingsRow[0]?.publicUrl?.trim()
  if (publicUrl && /^https:\/\//i.test(publicUrl)) {
    return publicUrl.replace(/\/+$/, '')
  }

  const admin = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.role, 'admin'))
    .limit(1)
  const adminEmail = admin[0]?.email?.trim()
  if (adminEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    return `mailto:${adminEmail}`
  }
  return 'mailto:admin@mimirr.app'
}

async function resolveOrigin(sub: PushSubscriptionRow): Promise<string | null> {
  if (sub.appOrigin && /^https?:\/\//i.test(sub.appOrigin)) return sub.appOrigin
  const settingsRow = await db
    .select({ publicUrl: notificationSettings.publicUrl })
    .from(notificationSettings)
    .where(eq(notificationSettings.id, 1))
    .limit(1)
  const publicUrl = settingsRow[0]?.publicUrl?.trim()
  return publicUrl && /^https?:\/\//i.test(publicUrl) ? publicUrl : null
}

/**
 * Deliver one push message to one stored subscription. Deletes the row when the
 * push service reports the subscription as gone (404/410).
 */
export async function sendPushToSubscription(
  sub: PushSubscriptionRow,
  message: PushMessage,
  context?: { keys?: VapidKeys; subject?: string }
): Promise<PushSendOutcome> {
  const origin = await resolveOrigin(sub)
  if (!origin) {
    logger.warn('Skipping push delivery: no app origin or public URL known', { subscriptionId: sub.id })
    return 'failed'
  }

  const keys = context?.keys ?? (await getVapidKeys())
  const subject = context?.subject ?? (await getVapidSubject())

  let body: Buffer
  try {
    body = encryptPushPayload(
      Buffer.from(buildDeclarativePayload(message, origin), 'utf8'),
      sub.p256dh,
      sub.auth
    )
  } catch (error) {
    logger.warn('Removing push subscription with invalid encryption keys', {
      subscriptionId: sub.id,
      error: error instanceof Error ? error.message : String(error),
    })
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id))
    return 'gone'
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/octet-stream',
    'Content-Encoding': 'aes128gcm',
    TTL: String(PUSH_TTL_SECONDS),
    Urgency: 'normal',
    Authorization: buildVapidAuthorization(sub.endpoint, keys, subject),
  }
  if (message.tag && TOPIC_PATTERN.test(message.tag)) {
    headers.Topic = message.tag
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), PUSH_TIMEOUT_MS)
  try {
    const response = await fetch(sub.endpoint, {
      method: 'POST',
      headers,
      body: new Uint8Array(body),
      signal: controller.signal,
    })

    if (response.status === 404 || response.status === 410) {
      await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id))
      logger.info('Removed expired push subscription', {
        subscriptionId: sub.id,
        userId: sub.userId,
        status: response.status,
      })
      return 'gone'
    }

    if (!response.ok) {
      const detail = (await response.text().catch(() => '')).slice(0, 200)
      logger.warn('Push service rejected notification', {
        subscriptionId: sub.id,
        status: response.status,
        pushService: new URL(sub.endpoint).host,
        detail,
      })
      return 'failed'
    }

    await db
      .update(pushSubscriptions)
      .set({ lastSuccessAt: new Date() })
      .where(eq(pushSubscriptions.id, sub.id))
    return 'sent'
  } catch (error) {
    logger.warn('Push delivery failed', {
      subscriptionId: sub.id,
      pushService: new URL(sub.endpoint).host,
      error: error instanceof Error ? error.message : String(error),
    })
    return 'failed'
  } finally {
    clearTimeout(timeoutId)
  }
}

/**
 * Deliver one push message to every registered device on a user account.
 */
export async function sendPushToUser(
  userId: number,
  message: PushMessage,
  options?: { subscriptionId?: number }
): Promise<{ sent: number; removed: number; failed: number; devices: number }> {
  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))

  const targets = options?.subscriptionId
    ? subs.filter((s) => s.id === options.subscriptionId)
    : subs

  if (targets.length === 0) {
    return { sent: 0, removed: 0, failed: 0, devices: 0 }
  }

  const keys = await getVapidKeys()
  const subject = await getVapidSubject()
  const outcomes = await Promise.all(
    targets.map((sub) => sendPushToSubscription(sub, message, { keys, subject }))
  )

  return {
    sent: outcomes.filter((o) => o === 'sent').length,
    removed: outcomes.filter((o) => o === 'gone').length,
    failed: outcomes.filter((o) => o === 'failed').length,
    devices: targets.length,
  }
}

/**
 * Human-readable device label such as "Safari on iPhone (Home Screen app)".
 */
export function describeDevice(userAgent: string, standalone: boolean): string {
  const ua = userAgent || ''
  let os = 'Unknown device'
  if (/iPhone/i.test(ua)) os = 'iPhone'
  else if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua))) os = 'iPad'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/Windows/i.test(ua)) os = 'Windows'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  else if (/CrOS/i.test(ua)) os = 'ChromeOS'
  else if (/Linux/i.test(ua)) os = 'Linux'

  let browser = 'Browser'
  if (/Edg\//i.test(ua)) browser = 'Edge'
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet'
  else if (/OPR\//i.test(ua)) browser = 'Opera'
  else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox'
  else if (/CriOS|Chrome/i.test(ua)) browser = 'Chrome'
  else if (/Safari/i.test(ua)) browser = 'Safari'

  return `${browser} on ${os}${standalone ? ' (installed app)' : ''}`
}

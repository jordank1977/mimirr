import { desc, eq } from 'drizzle-orm'
import { db, pushSubscriptions, users } from '@/lib/db'
import { NotificationService, type AlertDeliveryResult, type UserNotificationRules } from './notification.service'
import { AudiobookshelfService } from './audiobookshelf.service'
import { BookLoreService } from './booklore.service'
import { getEmailTransportStatus } from './email-notification.service'
import { getKindleConfig } from './kindle/kindle-config'
import { sendPushToUser } from './push.service'

/**
 * Shared read model for "User Notification Preferences" (self-service) and
 * "Admin User Notification Controls" (admin editing another account).
 */

export interface NotificationDevice {
  id: number
  deviceLabel: string
  pushService: string
  createdAt: Date
  lastSuccessAt: Date | null
}

export interface NotificationAccount {
  userId: number
  username: string
  email: string
  role: 'admin' | 'user'
  rules: UserNotificationRules
  devices: NotificationDevice[]
  server: {
    pushEnabled: boolean
    emailEnabled: boolean
    emailAvailable: boolean
    kindleConfigured: boolean
    bookloreConfigured: boolean
    audiobookshelfConfigured: boolean
  }
}

export async function getNotificationAccount(userId: number): Promise<NotificationAccount | null> {
  const userRows = await db
    .select({ id: users.id, username: users.username, email: users.email, role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)
  const user = userRows[0]
  if (!user) return null

  const [rules, deviceRows, settings, emailStatus, kindleConfig, bookloreConfig, absConfig] = await Promise.all([
    NotificationService.getUserRules(userId),
    db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId))
      .orderBy(desc(pushSubscriptions.createdAt)),
    NotificationService.getSettings(),
    getEmailTransportStatus(),
    getKindleConfig(),
    BookLoreService.getConfig(),
    AudiobookshelfService.getConfig(),
  ])

  return {
    userId: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    rules,
    devices: deviceRows.map((d) => ({
      id: d.id,
      deviceLabel: d.deviceLabel || 'Unknown device',
      pushService: (() => {
        try {
          return new URL(d.endpoint).host
        } catch {
          return 'unknown'
        }
      })(),
      createdAt: d.createdAt,
      lastSuccessAt: d.lastSuccessAt,
    })),
    server: {
      pushEnabled: settings?.pushEnabled !== false,
      emailEnabled: Boolean(settings?.emailEnabled),
      emailAvailable: emailStatus.available,
      kindleConfigured: Boolean(kindleConfig.enabled && kindleConfig.configured),
      bookloreConfigured: Boolean(bookloreConfig),
      audiobookshelfConfigured: absConfig.configured,
    },
  }
}

/**
 * Send a test alert. With a device ID, only that device receives a push.
 * Without one, every enabled channel on the account receives a test.
 */
export async function sendTestAlert(
  userId: number,
  options?: { subscriptionId?: number }
): Promise<AlertDeliveryResult> {
  if (options?.subscriptionId) {
    const push = await sendPushToUser(
      userId,
      {
        title: 'Test alert',
        body: 'Mimirr alerts work on this device.',
        path: '/settings/general',
        type: 'test',
        tag: 'mimirr-test',
      },
      { subscriptionId: options.subscriptionId }
    )
    return { inApp: false, push, email: null }
  }

  return NotificationService.deliverToUser(
    userId,
    {
      type: 'test',
      title: 'Test alert',
      message: 'Mimirr alerts work for this account.',
      link: '/settings/general',
      tag: 'mimirr-test',
    },
    { force: true }
  )
}

export async function removeDevice(userId: number, deviceId: number): Promise<boolean> {
  const rows = await db
    .select({ id: pushSubscriptions.id, userId: pushSubscriptions.userId })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.id, deviceId))
    .limit(1)
  if (!rows[0] || rows[0].userId !== userId) return false
  await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, deviceId))
  return true
}

import { db, notificationSettings, notifications, userNotificationPreferences, users } from '@/lib/db'
import { eq, desc, and, count } from 'drizzle-orm'
import { logger } from '@/lib/utils/logger'
import { htmlToPlainText } from '@/lib/utils/rich-text'
import type {
  BookshelfInstance,
  NewNotification,
  NotificationSettings,
  NotificationType,
  UserNotificationPreferences,
} from '@/lib/db/schema'
import { sendPushToUser } from './push.service'
import { sendEmailAlert } from './email-notification.service'

export type { NotificationType }

interface DiscordEmbed {
  title: string
  description: string
  color: number
  timestamp?: string
  fields?: Array<{ name: string; value: string; inline?: boolean }>
  thumbnail?: {
    url: string
  }
}

interface DiscordWebhookPayload {
  username?: string
  avatar_url?: string
  embeds: DiscordEmbed[]
}

/** Reader alerts: fired only once a title is confirmed on its final destination. */
export const READER_READY_TYPES: ReadonlySet<NotificationType> = new Set([
  'kindle_ready',
  'booklore_ready',
  'audiobookshelf_ready',
  'library_ready',
])

/** Reader lifecycle and delivery events. */
const READER_LIFECYCLE_TYPES: ReadonlySet<NotificationType> = new Set([
  'request_approved',
  'request_declined',
  'reader_kindle_error',
])

/** Admin request activity alerts. */
const ADMIN_REQUEST_TYPES: ReadonlySet<NotificationType> = new Set([
  'request_submitted',
  'request_cancelled',
])

/** Admin failure alerts. */
const ADMIN_ERROR_TYPES: ReadonlySet<NotificationType> = new Set([
  'bookshelf_error',
  'request_error',
  'kindle_error',
  'destination_unverified',
])

export interface UserNotificationRules {
  inAppEnabled: boolean
  pushEnabled: boolean
  emailEnabled: boolean
  notifyKindleReady: boolean
  notifyBookloreReady: boolean
  notifyAudiobookReady: boolean
  confirmAudiobookshelf: boolean
  notifyRequestApproved: boolean
  notifyRequestDeclined: boolean
  notifyKindleFailure: boolean
  notifyAdminNewRequests: boolean
  notifyAdminCancelledRequests: boolean
  notifyAdminBookshelfErrors: boolean
  notifyAdminKindleErrors: boolean
  notifyAdminUnverified: boolean
}

export const DEFAULT_USER_NOTIFICATION_RULES: UserNotificationRules = {
  inAppEnabled: true,
  pushEnabled: true,
  emailEnabled: false,
  notifyKindleReady: true,
  notifyBookloreReady: true,
  notifyAudiobookReady: true,
  confirmAudiobookshelf: true,
  notifyRequestApproved: false,
  notifyRequestDeclined: true,
  notifyKindleFailure: true,
  notifyAdminNewRequests: true,
  notifyAdminCancelledRequests: true,
  notifyAdminBookshelfErrors: true,
  notifyAdminKindleErrors: true,
  notifyAdminUnverified: true,
}

export interface AlertInput {
  type: NotificationType
  title: string
  message: string
  /** Optional instance context for library_ready routing. */
  instance?: BookshelfInstance
  /** Relative in-app path, e.g. `/requests`. */
  link?: string
  /** Push replacement tag so repeated alerts for one request collapse. */
  tag?: string
  /** Optional extra link for the email body, e.g. an Audiobookshelf item page. */
  externalLink?: { url: string; label: string }
}

export interface AlertDeliveryResult {
  skipped?: string
  inApp: boolean
  push: { sent: number; removed: number; failed: number; devices: number } | null
  email: 'sent' | 'failed' | null
}

function toRules(row: UserNotificationPreferences | undefined): UserNotificationRules {
  if (!row) return { ...DEFAULT_USER_NOTIFICATION_RULES }
  return {
    inAppEnabled: row.inAppEnabled,
    pushEnabled: row.pushEnabled,
    emailEnabled: row.emailEnabled,
    notifyKindleReady: row.notifyKindleReady,
    notifyBookloreReady: row.notifyBookloreReady,
    notifyAudiobookReady: row.notifyAudiobookReady,
    confirmAudiobookshelf: row.confirmAudiobookshelf,
    notifyRequestApproved: row.notifyRequestApproved,
    notifyRequestDeclined: row.notifyRequestDeclined,
    notifyKindleFailure: row.notifyKindleFailure,
    notifyAdminNewRequests: row.notifyAdminNewRequests,
    notifyAdminCancelledRequests: row.notifyAdminCancelledRequests,
    notifyAdminBookshelfErrors: row.notifyAdminBookshelfErrors,
    notifyAdminKindleErrors: row.notifyAdminKindleErrors,
    notifyAdminUnverified: row.notifyAdminUnverified,
  }
}

function checkRuleSkipReason(alert: AlertInput, rules: UserNotificationRules): string | null {
  switch (alert.type) {
    case 'kindle_ready':
      return rules.notifyKindleReady ? null : 'kindle ready alerts off'
    case 'booklore_ready':
      return rules.notifyBookloreReady ? null : 'booklore ready alerts off'
    case 'audiobookshelf_ready':
      return rules.notifyAudiobookReady ? null : 'audiobook ready alerts off'
    case 'library_ready':
      return alert.instance === 'audiobook'
        ? rules.notifyAudiobookReady
          ? null
          : 'audiobook ready alerts off'
        : rules.notifyBookloreReady
          ? null
          : 'booklore ready alerts off'
    case 'request_approved':
      return rules.notifyRequestApproved ? null : 'approved alerts off'
    case 'request_declined':
      return rules.notifyRequestDeclined ? null : 'declined alerts off'
    case 'reader_kindle_error':
      return rules.notifyKindleFailure ? null : 'kindle failure alerts off'
    case 'request_submitted':
      return rules.notifyAdminNewRequests ? null : 'new request alerts off'
    case 'request_cancelled':
      return rules.notifyAdminCancelledRequests ? null : 'cancelled request alerts off'
    case 'bookshelf_error':
    case 'request_error':
      return rules.notifyAdminBookshelfErrors ? null : 'bookshelf error alerts off'
    case 'kindle_error':
      return rules.notifyAdminKindleErrors ? null : 'admin kindle error alerts off'
    case 'destination_unverified':
      return rules.notifyAdminUnverified ? null : 'indexing timeout alerts off'
    default:
      return null
  }
}

function formatUserFacingAlertCopy(params: {
  type: NotificationType
  notificationTitle: string
  bookTitle: string
  bookDescription: string
  requestedBy: string
  status: string
  format: string
}): { title: string; message: string } {
  const { type, notificationTitle, bookTitle, bookDescription, requestedBy, status, format } = params
  switch (type) {
    case 'request_submitted':
      return {
        title: 'New book request',
        message:
          format && format !== 'Unknown'
            ? `${requestedBy} requested ${bookTitle} (${format}).`
            : `${requestedBy} requested ${bookTitle}.`,
      }
    case 'request_cancelled':
      return {
        title: 'Request cancelled',
        message: `${requestedBy} cancelled ${bookTitle}.`,
      }
    case 'request_approved':
      return {
        title: status === 'Auto-Approved' ? 'Request auto-approved' : 'Request approved',
        message: `${bookTitle} was approved.`,
      }
    case 'request_declined':
      return {
        title: 'Request declined',
        message: `${bookTitle} was declined.`,
      }
    case 'bookshelf_error':
    case 'request_error':
      return {
        title: 'Bookshelf error',
        message: `${bookTitle}: ${bookDescription}`,
      }
    default:
      return {
        title: notificationTitle,
        message: `${bookTitle} - ${status}`,
      }
  }
}

export class NotificationService {
  /**
   * Get notification settings
   */
  static async getSettings() {
    try {
      const result = await db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.id, 1))
        .limit(1)

      return result[0] || null
    } catch (error) {
      logger.error('Failed to get notification settings', { error: error instanceof Error ? error.message : error })
      return null
    }
  }

  /**
   * Update notification settings
   */
  static async updateSettings(data: {
    discordEnabled?: boolean
    discordWebhookUrl?: string
    discordBotUsername?: string
    discordBotAvatarUrl?: string
    notifyRequestApproved?: boolean
    notifyRequestDeclined?: boolean
    notifyRequestAvailable?: boolean
    notifyRequestSubmitted?: boolean
    notifyBookshelfError?: boolean
    pushEnabled?: boolean
    emailEnabled?: boolean
    publicUrl?: string | null
  }) {
    try {
      const settings = await this.getSettings()

      const updateData: Partial<NotificationSettings> = {
        updatedAt: new Date(),
      }

      if (typeof data.discordEnabled === 'boolean') {
        updateData.discordEnabled = data.discordEnabled
      }
      if (data.discordWebhookUrl !== undefined) {
        updateData.discordWebhookUrl = data.discordWebhookUrl
      }
      if (data.discordBotUsername !== undefined) {
        updateData.discordBotUsername = data.discordBotUsername
      }
      if (data.discordBotAvatarUrl !== undefined) {
        updateData.discordBotAvatarUrl = data.discordBotAvatarUrl
      }
      if (typeof data.notifyRequestApproved === 'boolean') {
        updateData.notifyRequestApproved = data.notifyRequestApproved
      }
      if (typeof data.notifyRequestDeclined === 'boolean') {
        updateData.notifyRequestDeclined = data.notifyRequestDeclined
      }
      if (typeof data.notifyRequestAvailable === 'boolean') {
        updateData.notifyRequestAvailable = data.notifyRequestAvailable
      }
      if (typeof data.notifyRequestSubmitted === 'boolean') {
        updateData.notifyRequestSubmitted = data.notifyRequestSubmitted
      }
      if (typeof data.notifyBookshelfError === 'boolean') {
        updateData.notifyBookshelfError = data.notifyBookshelfError
      }
      if (typeof data.pushEnabled === 'boolean') {
        updateData.pushEnabled = data.pushEnabled
      }
      if (typeof data.emailEnabled === 'boolean') {
        updateData.emailEnabled = data.emailEnabled
      }
      if (data.publicUrl !== undefined) {
        updateData.publicUrl = data.publicUrl ? data.publicUrl.trim().replace(/\/+$/, '') : null
      }

      if (!settings) {
        // Create settings if they don't exist
        const result = await db
          .insert(notificationSettings)
          .values({
            id: 1,
            ...updateData,
            createdAt: new Date(),
          })
          .returning()

        return result[0]
      }

      const result = await db
        .update(notificationSettings)
        .set(updateData)
        .where(eq(notificationSettings.id, 1))
        .returning()

      return result[0]
    } catch (error) {
      logger.error('Failed to update notification settings', { error: error instanceof Error ? error.message : error })
      throw error
    }
  }

  /**
   * Send Discord webhook notification (Overseerr-style format)
   */
  static async sendDiscordNotification(
    type: NotificationType,
    notificationTitle: string,
    bookTitle: string,
    bookAuthor: string,
    bookDescription: string,
    bookCoverImage: string | undefined,
    requestedBy: string,
    status: string,
    format: string
  ): Promise<boolean> {
    try {
      const settings = await this.getSettings()

      if (!settings || !settings.discordEnabled || !settings.discordWebhookUrl) {
        logger.debug('Discord notifications not configured or disabled')
        return false
      }

      // Check if this notification type is enabled
      const typeEnabled = this.isNotificationTypeEnabled(type, settings)
      if (!typeEnabled) {
        logger.debug(`Discord notification type ${type} is disabled`)
        return false
      }

      // Color based on notification type
      const color = this.getNotificationColor(type)

      // Truncate description if too long (Discord limit is 4096, we'll use 300 for readability)
      const plainDescription = htmlToPlainText(bookDescription)
      const truncatedDescription = plainDescription.length > 300
        ? plainDescription.substring(0, 297) + '...'
        : plainDescription

      const embed: DiscordEmbed = {
        title: `${notificationTitle}`,
        description: `**${bookTitle}**\n*${bookAuthor}*\n\n${truncatedDescription}`,
        color,
        timestamp: new Date().toISOString(),
        fields: [
          { name: 'Requested By', value: requestedBy, inline: true },
          { name: 'Request Status', value: status, inline: true },
          { name: 'Requested Format', value: format, inline: true },
        ],
      }

      // Add book cover as thumbnail if available and is a valid absolute URL
      if (bookCoverImage && /^https?:\/\//i.test(bookCoverImage)) {
        embed.thumbnail = {
          url: bookCoverImage,
        }
      }

      const payload: DiscordWebhookPayload = {
        username: settings.discordBotUsername || 'Mimirr',
        avatar_url: settings.discordBotAvatarUrl || undefined,
        embeds: [embed],
      }

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 8000)
      let response: Response
      try {
        response = await fetch(settings.discordWebhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        })
      } finally {
        clearTimeout(timeoutId)
      }

      if (!response.ok) {
        throw new Error(`Discord webhook failed: ${response.statusText}`)
      }

      logger.info('Discord notification sent', { type, notificationTitle })
      return true
    } catch (error) {
      logger.error('Failed to send Discord notification', { error: error instanceof Error ? error.message : error, type, notificationTitle })
      return false
    }
  }

  /**
   * Create in-app notification
   */
  static async createNotification(
    userId: number,
    type: NotificationType,
    title: string,
    message: string,
    link?: string
  ): Promise<void> {
    try {
      const notification: NewNotification = {
        userId,
        type,
        title,
        message,
        link,
      }

      await db.insert(notifications).values(notification)
      logger.info('In-app notification created', { userId, type, title })
    } catch (error) {
      logger.error('Failed to create in-app notification', { error: error instanceof Error ? error.message : error, userId, type })
      throw error
    }
  }

  /**
   * Read a user's notification rules (defaults when no row exists yet).
   */
  static async getUserRules(userId: number): Promise<UserNotificationRules> {
    const rows = await db
      .select()
      .from(userNotificationPreferences)
      .where(eq(userNotificationPreferences.userId, userId))
      .limit(1)
    return toRules(rows[0])
  }

  /**
   * Upsert a user's notification rules. Only provided keys change.
   */
  static async updateUserRules(
    userId: number,
    patch: Partial<UserNotificationRules>
  ): Promise<UserNotificationRules> {
    const current = await this.getUserRules(userId)
    const next: UserNotificationRules = { ...current }
    for (const key of Object.keys(DEFAULT_USER_NOTIFICATION_RULES) as Array<keyof UserNotificationRules>) {
      if (typeof patch[key] === 'boolean') {
        next[key] = patch[key] as boolean
      }
    }

    const legacySummary = {
      notifyReady: next.notifyKindleReady || next.notifyBookloreReady || next.notifyAudiobookReady,
      notifyAdminRequests: next.notifyAdminNewRequests || next.notifyAdminCancelledRequests,
      notifyAdminErrors:
        next.notifyAdminBookshelfErrors || next.notifyAdminKindleErrors || next.notifyAdminUnverified,
    }

    const now = new Date()
    await db
      .insert(userNotificationPreferences)
      .values({ userId, ...next, ...legacySummary, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: userNotificationPreferences.userId,
        set: { ...next, ...legacySummary, updatedAt: now },
      })

    return next
  }

  /**
   * Notification Dispatcher: deliver one alert to one user across the In-App Inbox,
   * Web Push Engine, and Email Alert Sender according to global and per-user rules.
   * Each channel fails independently and never throws to the caller.
   */
  static async deliverToUser(
    userId: number,
    alert: AlertInput,
    options?: { force?: boolean }
  ): Promise<AlertDeliveryResult> {
    const result: AlertDeliveryResult = { inApp: false, push: null, email: null }

    try {
      const isReady = READER_READY_TYPES.has(alert.type)
      const isReaderLifecycle = READER_LIFECYCLE_TYPES.has(alert.type)
      const isAdminRequest = ADMIN_REQUEST_TYPES.has(alert.type)
      const isAdminError = ADMIN_ERROR_TYPES.has(alert.type)
      const isTest = alert.type === 'test'

      if (!isReady && !isReaderLifecycle && !isAdminRequest && !isAdminError && !isTest) {
        return { ...result, skipped: 'discord-only event' }
      }

      const userRows = await db
        .select({ email: users.email, role: users.role, username: users.username })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      const user = userRows[0]
      if (!user || user.username === 'system_sync') {
        return { ...result, skipped: 'no deliverable user' }
      }
      if ((isAdminRequest || isAdminError) && user.role !== 'admin') {
        return { ...result, skipped: 'admin-only event' }
      }

      const rules = await this.getUserRules(userId)
      if (!options?.force) {
        const skipReason = checkRuleSkipReason(alert, rules)
        if (skipReason) return { ...result, skipped: skipReason }
      }

      const globalSettings = await this.getSettings()
      const pushAllowed = globalSettings?.pushEnabled !== false
      const emailAllowed = Boolean(globalSettings?.emailEnabled)
      const link = alert.link || '/requests'

      if (rules.inAppEnabled || options?.force) {
        try {
          await this.createNotification(userId, alert.type, alert.title, alert.message, link)
          result.inApp = true
        } catch {
          // Logged inside createNotification
        }
      }

      const tasks: Array<Promise<void>> = []

      if (pushAllowed && (rules.pushEnabled || options?.force)) {
        tasks.push(
          (async () => {
            const badgeCount = await this.getUnreadCount(userId)
            result.push = await sendPushToUser(userId, {
              title: alert.title,
              body: alert.message,
              path: link,
              type: alert.type,
              tag: alert.tag,
              badgeCount,
            })
          })().catch((error) => {
            logger.error('Push channel failed', {
              userId,
              type: alert.type,
              error: error instanceof Error ? error.message : String(error),
            })
          })
        )
      }

      if (emailAllowed && (rules.emailEnabled || options?.force) && user.email) {
        tasks.push(
          (async () => {
            const publicUrl = globalSettings?.publicUrl?.replace(/\/+$/, '')
            const emailLink = alert.externalLink
              ? alert.externalLink
              : publicUrl
                ? { url: `${publicUrl}${link}`, label: 'Open Mimirr' }
                : undefined
            try {
              await sendEmailAlert({
                to: user.email,
                subject: alert.title,
                heading: alert.title,
                body: alert.message,
                link: emailLink,
              })
              result.email = 'sent'
            } catch (error) {
              result.email = 'failed'
              logger.error('Email channel failed', {
                userId,
                type: alert.type,
                error: error instanceof Error ? error.message : String(error),
              })
            }
          })()
        )
      }

      await Promise.all(tasks)
      logger.info('Alert delivered', {
        userId,
        type: alert.type,
        inApp: result.inApp,
        pushSent: result.push?.sent ?? 0,
        emailStatus: result.email,
      })
    } catch (error) {
      logger.error('Notification dispatcher failed', {
        userId,
        type: alert.type,
        error: error instanceof Error ? error.message : String(error),
      })
    }

    return result
  }

  /**
   * Request lifecycle notification: posts to the admin Discord webhook and routes
   * admin-facing types to admin inboxes/devices. Reader alerts are sent exclusively
   * by ReadyAlertService once a title is confirmed on its destination.
   */
  static async sendNotification(
    userId: number | number[], // Can be single user or array for admins
    type: NotificationType,
    notificationTitle: string,
    bookTitle: string,
    bookAuthor: string,
    bookDescription: string,
    bookCoverImage: string | undefined,
    requestedBy: string,
    status: string,
    format: string,
    link?: string
  ): Promise<void> {
    try {
      // Send Discord notification
      await this.sendDiscordNotification(
        type,
        notificationTitle,
        bookTitle,
        bookAuthor,
        bookDescription,
        bookCoverImage,
        requestedBy,
        status,
        format
      )

      const userIds = Array.isArray(userId) ? userId : [userId]
      const copy = formatUserFacingAlertCopy({
        type,
        notificationTitle,
        bookTitle,
        bookDescription,
        requestedBy,
        status,
        format,
      })

      for (const uid of userIds) {
        await this.deliverToUser(uid, {
          type,
          title: copy.title,
          message: copy.message,
          link,
        })
      }
    } catch (error) {
      logger.error('Failed to send notification', { error: error instanceof Error ? error.message : error, userId, type })
    }
  }

  /**
   * Get all admin user IDs
   */
  static async getAdminUserIds(): Promise<number[]> {
    try {
      const admins = await db
        .select({ id: users.id, username: users.username })
        .from(users)
        .where(eq(users.role, 'admin'))

      const adminIds = admins.map((a) => a.id)
      logger.debug('Found admin users', {
        count: admins.length,
        admins: admins.map(a => ({ id: a.id, username: a.username }))
      })

      return adminIds
    } catch (error) {
      logger.error('Failed to get admin user IDs', { error: error instanceof Error ? error.message : error })
      return []
    }
  }

  /**
   * Get notifications for a user
   */
  static async getUserNotifications(userId: number, limit = 50) {
    try {
      const result = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, userId))
        .orderBy(desc(notifications.createdAt))
        .limit(limit)

      logger.debug('Retrieved notifications for user', { userId, count: result.length })
      return result
    } catch (error) {
      logger.error('Failed to get user notifications', { error: error instanceof Error ? error.message : error, userId })
      return []
    }
  }

  /**
   * Get unread notification count
   */
  static async getUnreadCount(userId: number): Promise<number> {
    try {
      const result = await db
        .select({ value: count() })
        .from(notifications)
        .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)))

      return Number(result[0]?.value ?? 0)
    } catch (error) {
      logger.error('Failed to get unread count', { error: error instanceof Error ? error.message : error, userId })
      return 0
    }
  }

  /**
   * Mark notification as read
   */
  static async markAsRead(notificationId: number, userId: number): Promise<void> {
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
    } catch (error) {
      logger.error('Failed to mark notification as read', { error: error instanceof Error ? error.message : error, notificationId })
      throw error
    }
  }

  /**
   * Mark all notifications as read
   */
  static async markAllAsRead(userId: number): Promise<void> {
    try {
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.userId, userId))
    } catch (error) {
      logger.error('Failed to mark all notifications as read', { error: error instanceof Error ? error.message : error, userId })
      throw error
    }
  }

  /**
   * Test Discord webhook
   */
  static async testDiscordWebhook(webhookUrl: string): Promise<boolean> {
    try {
      const payload: DiscordWebhookPayload = {
        username: 'Mimirr',
        embeds: [
          {
            title: 'Test Notification',
            description: 'This is a test notification from Mimirr. Your Discord webhook is configured correctly!',
            color: 0x8b5cf6, // Purple color
            timestamp: new Date().toISOString(),
          },
        ],
      }

      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 8000)
      let response: Response
      try {
        response = await fetch(webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        })
      } finally {
        clearTimeout(timeoutId)
      }

      return response.ok
    } catch (error) {
      logger.error('Failed to test Discord webhook', { error: error instanceof Error ? error.message : error })
      return false
    }
  }

  /**
   * Check if notification type is enabled in settings
   */
  private static isNotificationTypeEnabled(
    type: NotificationType,
    settings: NotificationSettings
  ): boolean {
    switch (type) {
      case 'request_approved':
        return settings.notifyRequestApproved
      case 'request_declined':
      case 'request_cancelled':
        return settings.notifyRequestDeclined
      case 'request_available':
        return settings.notifyRequestAvailable
      case 'request_submitted':
        return settings.notifyRequestSubmitted
      case 'bookshelf_error':
      case 'request_error':
      case 'kindle_error':
      case 'destination_unverified':
        return settings.notifyBookshelfError
      default:
        return false
    }
  }

  /**
   * Get color for notification type (Discord embed color)
   */
  private static getNotificationColor(type: NotificationType): number {
    switch (type) {
      case 'request_approved':
        return 0x22c55e // Green
      case 'request_declined':
      case 'request_cancelled':
      case 'request_error':
      case 'bookshelf_error':
      case 'kindle_error':
      case 'destination_unverified':
        return 0xef4444 // Red
      case 'request_available':
        return 0x3b82f6 // Blue
      case 'request_submitted':
        return 0xf59e0b // Amber
      default:
        return 0x8b5cf6 // Purple (default)
    }
  }
}

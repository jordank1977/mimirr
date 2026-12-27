import { sql } from 'drizzle-orm'
import { sqliteTable, text, integer, uniqueIndex } from 'drizzle-orm/sqlite-core'

export type BookshelfInstance = 'ebook' | 'audiobook'

export const KINDLE_DELIVERY_STATUSES = [
  'none',
  'pending',
  'processing',
  'sent',
  'failed',
] as const
export type KindleDeliveryStatus = (typeof KINDLE_DELIVERY_STATUSES)[number]

export const NOTIFICATION_TYPES = [
  // Reader request lifecycle events (also posted to Discord)
  'request_approved',
  'request_declined',
  // Legacy Discord-only request lifecycle event
  'request_available',
  // Admin operational events
  'request_submitted',
  'request_cancelled',
  'bookshelf_error',
  'request_error',
  'kindle_error',
  'destination_unverified',
  // Reader destination-ready and delivery events
  'kindle_ready',
  'booklore_ready',
  'audiobookshelf_ready',
  'library_ready',
  'reader_kindle_error',
  // Device test alerts
  'test',
] as const
export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

export const READY_DESTINATIONS = [
  'kindle',
  'booklore',
  'audiobookshelf',
  'library',
  'unverified',
  'expired',
] as const
export type ReadyDestination = (typeof READY_DESTINATIONS)[number]

// Users table
export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  username: text('username').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: text('display_name'),
  avatar: text('avatar'),
  role: text('role', { enum: ['admin', 'user'] }).notNull().default('user'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  lastLoginAt: integer('last_login_at', { mode: 'timestamp' }),
  kindleEmail: text('kindle_email'),
  autoSendToKindle: integer('auto_send_to_kindle', { mode: 'boolean' })
    .notNull()
    .default(false),
  autoApprove: integer('auto_approve', { mode: 'boolean' })
    .notNull()
    .default(false),
})

// Requests table
export const requests = sqliteTable('requests', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  bookId: text('book_id').notNull(), // Goodreads work ID
  status: text('status', {
    enum: ['pending', 'approved', 'declined', 'available', 'processing', 'unreleased', 'error', 'Available', 'Processing', 'Unreleased'],
  })
    .notNull()
    .default('pending'),
  qualityProfileId: integer('quality_profile_id').notNull(), // Bookshelf quality profile ID
  bookshelfId: integer('bookshelf_id'), // ID in Bookshelf system
  requestedAt: integer('requested_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  processedAt: integer('processed_at', { mode: 'timestamp' }),
  processedBy: integer('processed_by').references(() => users.id),
  notes: text('notes'),
  completedAt: integer('completed_at', { mode: 'timestamp' }),
  lastPolledAt: integer('last_polled_at', { mode: 'timestamp' }),
  foreignBookId: text('foreign_book_id'),
  foreignAuthorId: text('foreign_author_id'),
  monitoringOption: text('monitoring_option'),
  instance: text('instance', { enum: ['ebook', 'audiobook'] })
    .notNull()
    .default('ebook'),
  sendToKindle: integer('send_to_kindle', { mode: 'boolean' })
    .notNull()
    .default(false),
  kindleDeliveryStatus: text('kindle_delivery_status', {
    enum: ['none', 'pending', 'processing', 'sent', 'failed'],
  })
    .notNull()
    .default('none'),
  kindleSentAt: integer('kindle_sent_at', { mode: 'timestamp' }),
  kindleError: text('kindle_error'),
  kindleAttempts: integer('kindle_attempts').notNull().default(0),
  notifiedAvailableAt: integer('notified_available_at', { mode: 'timestamp' }),
  readyDestination: text('ready_destination', { enum: READY_DESTINATIONS }),
})

// Book cache table
export const bookCache = sqliteTable('book_cache', {
  id: text('id').primaryKey(), // Hardcover book ID
  title: text('title').notNull(),
  author: text('author'),
  coverImage: text('cover_image'),
  description: text('description'),
  isbn: text('isbn'),
  isbn13: text('isbn13'),
  publishedDate: text('published_date'),
  publisher: text('publisher'),
  pageCount: integer('page_count'),
  genres: text('genres'), // JSON stringified array
  moods: text('moods'), // JSON stringified array
  paces: text('paces'), // JSON stringified array
  rating: text('rating'), // Store as text for precision
  cachedAt: integer('cached_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  lastAccessedAt: integer('last_accessed_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
})

// Settings table
export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  key: text('key').notNull().unique(),
  value: text('value').notNull(), // JSON stringified
  category: text('category').notNull(), // 'bookshelf', 'general', 'notifications'
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedBy: integer('updated_by').references(() => users.id),
})

// Notification settings table
export const notificationSettings = sqliteTable('notification_settings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  discordEnabled: integer('discord_enabled', { mode: 'boolean' }).notNull().default(false),
  discordWebhookUrl: text('discord_webhook_url'),
  discordBotUsername: text('discord_bot_username').default('Mimirr'),
  discordBotAvatarUrl: text('discord_bot_avatar_url'),
  notifyRequestApproved: integer('notify_request_approved', { mode: 'boolean' }).notNull().default(true),
  notifyRequestDeclined: integer('notify_request_declined', { mode: 'boolean' }).notNull().default(true),
  notifyRequestAvailable: integer('notify_request_available', { mode: 'boolean' }).notNull().default(true),
  notifyRequestSubmitted: integer('notify_request_submitted', { mode: 'boolean' }).notNull().default(true),
  notifyBookshelfError: integer('notify_bookshelf_error', { mode: 'boolean' }).notNull().default(true),
  pushEnabled: integer('push_enabled', { mode: 'boolean' }).notNull().default(true),
  emailEnabled: integer('email_enabled', { mode: 'boolean' }).notNull().default(false),
  publicUrl: text('public_url'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
})

// Notifications table
export const notifications = sqliteTable('notifications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  type: text('type', { enum: NOTIFICATION_TYPES }).notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  link: text('link'), // Optional link to relevant page
  isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
})

// Browser push subscriptions (one row per device/browser profile)
export const pushSubscriptions = sqliteTable('push_subscriptions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  appOrigin: text('app_origin'),
  deviceLabel: text('device_label'),
  userAgent: text('user_agent'),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  lastSuccessAt: integer('last_success_at', { mode: 'timestamp' }),
})

// Per-user notification channel and category rules
export const userNotificationPreferences = sqliteTable('user_notification_preferences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' })
    .unique(),
  inAppEnabled: integer('in_app_enabled', { mode: 'boolean' }).notNull().default(true),
  pushEnabled: integer('push_enabled', { mode: 'boolean' }).notNull().default(true),
  emailEnabled: integer('email_enabled', { mode: 'boolean' }).notNull().default(false),
  notifyReady: integer('notify_ready', { mode: 'boolean' }).notNull().default(true),
  notifyAdminRequests: integer('notify_admin_requests', { mode: 'boolean' }).notNull().default(true),
  notifyAdminErrors: integer('notify_admin_errors', { mode: 'boolean' }).notNull().default(true),
  notifyKindleReady: integer('notify_kindle_ready', { mode: 'boolean' }).notNull().default(true),
  notifyBookloreReady: integer('notify_booklore_ready', { mode: 'boolean' }).notNull().default(true),
  notifyAudiobookReady: integer('notify_audiobook_ready', { mode: 'boolean' }).notNull().default(true),
  confirmAudiobookshelf: integer('confirm_audiobookshelf', { mode: 'boolean' }).notNull().default(true),
  notifyRequestApproved: integer('notify_request_approved', { mode: 'boolean' }).notNull().default(false),
  notifyRequestDeclined: integer('notify_request_declined', { mode: 'boolean' }).notNull().default(true),
  notifyKindleFailure: integer('notify_kindle_failure', { mode: 'boolean' }).notNull().default(true),
  notifyAdminNewRequests: integer('notify_admin_new_requests', { mode: 'boolean' }).notNull().default(true),
  notifyAdminCancelledRequests: integer('notify_admin_cancelled_requests', { mode: 'boolean' }).notNull().default(true),
  notifyAdminBookshelfErrors: integer('notify_admin_bookshelf_errors', { mode: 'boolean' }).notNull().default(true),
  notifyAdminKindleErrors: integer('notify_admin_kindle_errors', { mode: 'boolean' }).notNull().default(true),
  notifyAdminUnverified: integer('notify_admin_unverified', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
})

// User preferences table (for personalized recommendations)
export const userPreferences = sqliteTable('user_preferences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' })
    .unique(),
  genreWeights: text('genre_weights').notNull(), // JSON: {genre: weight, ...}
  authorPreferences: text('author_preferences').notNull(), // JSON: [{name, weight}, ...]
  topGenres: text('top_genres').notNull(), // JSON: [genre1, genre2, ...]
  topAuthors: text('top_authors').notNull(), // JSON: [author1, author2, ...]
  topMoods: text('top_moods').notNull(), // JSON: [mood1, mood2, ...]
  topPaces: text('top_paces').notNull(), // JSON: [pace1, pace2, ...]
  totalRequests: integer('total_requests').notNull().default(0),
  lastRequestDate: integer('last_request_date', { mode: 'timestamp' }),
  recommendedPopularBooks: text('recommended_popular_books'), // JSON: [bookId1, bookId2, ...]
  recommendedNewBooks: text('recommended_new_books'), // JSON: [bookId1, bookId2, ...]
  recommendedAuthorBooks: text('recommended_author_books'), // JSON: [bookId1, bookId2, ...]
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  updatedAt: integer('updated_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
})

// Quality profile configurations table
export const qualityProfileConfigs = sqliteTable(
  'quality_profile_configs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    instance: text('instance', { enum: ['ebook', 'audiobook'] })
      .notNull()
      .default('ebook'),
    profileId: integer('profile_id').notNull(),
    profileName: text('profile_name').notNull(),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    orderIndex: integer('order_index').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('updated_at', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    uniqueIndex('quality_profile_configs_instance_profile_id_unique').on(
      table.instance,
      table.profileId
    ),
  ]
)

// Library books table (mirror of Readarr library)
export const libraryBooks = sqliteTable(
  'library_books',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    instance: text('instance', { enum: ['ebook', 'audiobook'] })
      .notNull()
      .default('ebook'),
    foreignBookId: text('foreign_book_id').notNull(),
    status: text('status').notNull(),
    bookshelfId: integer('bookshelf_id'),
    title: text('title').notNull().default(''),
    authorName: text('author_name').notNull().default(''),
  },
  (table) => [
    uniqueIndex('library_books_instance_foreign_book_id_unique').on(
      table.instance,
      table.foreignBookId
    ),
  ]
)

// Sessions table
export const sessions = sqliteTable('sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  token: text('token').notNull().unique(), // Store hashed token
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
})

// Sync jobs table
export const syncJobs = sqliteTable('sync_jobs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  instance: text('instance', { enum: ['ebook', 'audiobook'] })
    .notNull()
    .default('ebook'),
  status: text('status', {
    enum: ['idle', 'scanning', 'complete', 'error'],
  }).notNull().default('idle'),
  totalBooks: integer('total_books').notNull().default(0),
  processedBooks: integer('processed_books').notNull().default(0),
  currentLogMessage: text('current_log_message'),
  activityLog: text('activity_log'), // JSON stringified array of logs/partial warnings
  startedAt: integer('started_at', { mode: 'timestamp' })
    .notNull()
    .default(sql`(unixepoch())`),
  completedAt: integer('completed_at', { mode: 'timestamp' }),
})

// Type exports for use in application
type UserRow = typeof users.$inferSelect
export type User = Omit<UserRow, 'kindleEmail' | 'autoSendToKindle'> & {
  kindleEmail?: UserRow['kindleEmail']
  autoSendToKindle?: UserRow['autoSendToKindle']
}
export type NewUser = typeof users.$inferInsert
export type Session = typeof sessions.$inferSelect
export type NewSession = typeof sessions.$inferInsert
export type Request = typeof requests.$inferSelect
export type NewRequest = typeof requests.$inferInsert
export type BookCache = typeof bookCache.$inferSelect
export type NewBookCache = typeof bookCache.$inferInsert
export type Setting = typeof settings.$inferSelect
export type NewSetting = typeof settings.$inferInsert
export type NotificationSettings = typeof notificationSettings.$inferSelect
export type NewNotificationSettings = typeof notificationSettings.$inferInsert
export type Notification = typeof notifications.$inferSelect
export type NewNotification = typeof notifications.$inferInsert
export type UserPreferences = typeof userPreferences.$inferSelect
export type NewUserPreferences = typeof userPreferences.$inferInsert
export type QualityProfileConfig = typeof qualityProfileConfigs.$inferSelect
export type NewQualityProfileConfig = typeof qualityProfileConfigs.$inferInsert
export type LibraryBook = typeof libraryBooks.$inferSelect
export type NewLibraryBook = typeof libraryBooks.$inferInsert
export type SyncJob = typeof syncJobs.$inferSelect
export type NewSyncJob = typeof syncJobs.$inferInsert
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect
export type UserNotificationPreferences = typeof userNotificationPreferences.$inferSelect

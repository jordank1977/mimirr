import type { Client, Row } from '@libsql/client'

export interface MigrationLogger {
  info: (msg: string, meta?: Record<string, unknown>) => void
  error: (msg: string, meta?: Record<string, unknown>) => void
}

const defaultLogger: MigrationLogger = {
  info: (msg, meta) => {
    if (meta && Object.keys(meta).length > 0) {
      process.stdout.write(`${msg} ${JSON.stringify(meta)}\n`)
    } else {
      process.stdout.write(`${msg}\n`)
    }
  },
  error: (msg, meta) => {
    if (meta && Object.keys(meta).length > 0) {
      process.stderr.write(`${msg} ${JSON.stringify(meta)}\n`)
    } else {
      process.stderr.write(`${msg}\n`)
    }
  },
}

export const AUDIO_PROFILE_NAME_REGEX = /\b(spoken|audiobooks?|audio|mp3|m4b|flac)\b/i

export function isAudioProfileName(name: string | null | undefined): boolean {
  return Boolean(name && AUDIO_PROFILE_NAME_REGEX.test(name.trim()))
}

const USER_NOTIFICATION_TABLE_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS \`push_subscriptions\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`user_id\` integer NOT NULL,
    \`endpoint\` text NOT NULL,
    \`p256dh\` text NOT NULL,
    \`auth\` text NOT NULL,
    \`app_origin\` text,
    \`device_label\` text,
    \`user_agent\` text,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`last_success_at\` integer,
    FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`push_subscriptions_endpoint_unique\` ON \`push_subscriptions\` (\`endpoint\`)`,
  `CREATE TABLE IF NOT EXISTS \`user_notification_preferences\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`user_id\` integer NOT NULL,
    \`in_app_enabled\` integer DEFAULT true NOT NULL,
    \`push_enabled\` integer DEFAULT true NOT NULL,
    \`email_enabled\` integer DEFAULT false NOT NULL,
    \`notify_ready\` integer DEFAULT true NOT NULL,
    \`notify_admin_requests\` integer DEFAULT true NOT NULL,
    \`notify_admin_errors\` integer DEFAULT true NOT NULL,
    \`notify_kindle_ready\` integer DEFAULT true NOT NULL,
    \`notify_booklore_ready\` integer DEFAULT true NOT NULL,
    \`notify_audiobook_ready\` integer DEFAULT true NOT NULL,
    \`confirm_audiobookshelf\` integer DEFAULT true NOT NULL,
    \`notify_request_approved\` integer DEFAULT false NOT NULL,
    \`notify_request_declined\` integer DEFAULT true NOT NULL,
    \`notify_kindle_failure\` integer DEFAULT true NOT NULL,
    \`notify_admin_new_requests\` integer DEFAULT true NOT NULL,
    \`notify_admin_cancelled_requests\` integer DEFAULT true NOT NULL,
    \`notify_admin_bookshelf_errors\` integer DEFAULT true NOT NULL,
    \`notify_admin_kindle_errors\` integer DEFAULT true NOT NULL,
    \`notify_admin_unverified\` integer DEFAULT true NOT NULL,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`updated_at\` integer DEFAULT (unixepoch()) NOT NULL,
    FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`user_notification_preferences_user_id_unique\` ON \`user_notification_preferences\` (\`user_id\`)`,
]

const BASE_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS \`users\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`username\` text NOT NULL,
    \`email\` text NOT NULL,
    \`password_hash\` text NOT NULL,
    \`display_name\` text,
    \`avatar\` text,
    \`role\` text DEFAULT 'user' NOT NULL,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`updated_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`last_login_at\` integer,
    \`kindle_email\` text,
    \`auto_send_to_kindle\` integer DEFAULT false NOT NULL,
    \`auto_approve\` integer DEFAULT false NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`users_username_unique\` ON \`users\` (\`username\`)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`users_email_unique\` ON \`users\` (\`email\`)`,
  `CREATE TABLE IF NOT EXISTS \`book_cache\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`title\` text NOT NULL,
    \`author\` text,
    \`cover_image\` text,
    \`description\` text,
    \`isbn\` text,
    \`isbn13\` text,
    \`published_date\` text,
    \`publisher\` text,
    \`page_count\` integer,
    \`genres\` text,
    \`moods\` text,
    \`paces\` text,
    \`rating\` text,
    \`cached_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`last_accessed_at\` integer DEFAULT (unixepoch()) NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS \`library_books\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`instance\` text DEFAULT 'ebook' NOT NULL,
    \`foreign_book_id\` text NOT NULL,
    \`status\` text NOT NULL,
    \`bookshelf_id\` integer,
    \`title\` text DEFAULT '' NOT NULL,
    \`author_name\` text DEFAULT '' NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS \`notification_settings\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`discord_enabled\` integer DEFAULT false NOT NULL,
    \`discord_webhook_url\` text,
    \`discord_bot_username\` text DEFAULT 'Mimirr',
    \`discord_bot_avatar_url\` text,
    \`notify_request_approved\` integer DEFAULT true NOT NULL,
    \`notify_request_declined\` integer DEFAULT true NOT NULL,
    \`notify_request_available\` integer DEFAULT true NOT NULL,
    \`notify_request_submitted\` integer DEFAULT true NOT NULL,
    \`notify_bookshelf_error\` integer DEFAULT true NOT NULL,
    \`push_enabled\` integer DEFAULT true NOT NULL,
    \`email_enabled\` integer DEFAULT false NOT NULL,
    \`public_url\` text,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`updated_at\` integer DEFAULT (unixepoch()) NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS \`notifications\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`user_id\` integer NOT NULL,
    \`type\` text NOT NULL,
    \`title\` text NOT NULL,
    \`message\` text NOT NULL,
    \`link\` text,
    \`is_read\` integer DEFAULT false NOT NULL,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE TABLE IF NOT EXISTS \`quality_profile_configs\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`instance\` text DEFAULT 'ebook' NOT NULL,
    \`profile_id\` integer NOT NULL,
    \`profile_name\` text NOT NULL,
    \`enabled\` integer DEFAULT true NOT NULL,
    \`order_index\` integer NOT NULL,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`updated_at\` integer DEFAULT (unixepoch()) NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS \`requests\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`user_id\` integer NOT NULL,
    \`book_id\` text NOT NULL,
    \`status\` text DEFAULT 'pending' NOT NULL,
    \`quality_profile_id\` integer NOT NULL,
    \`bookshelf_id\` integer,
    \`requested_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`processed_at\` integer,
    \`processed_by\` integer,
    \`notes\` text,
    \`completed_at\` integer,
    \`last_polled_at\` integer,
    \`foreign_book_id\` text,
    \`foreign_author_id\` text,
    \`monitoring_option\` text,
    \`instance\` text DEFAULT 'ebook' NOT NULL,
    \`send_to_kindle\` integer DEFAULT false NOT NULL,
    \`kindle_delivery_status\` text DEFAULT 'none' NOT NULL,
    \`kindle_sent_at\` integer,
    \`kindle_error\` text,
    \`kindle_attempts\` integer DEFAULT 0 NOT NULL,
    \`notified_available_at\` integer,
    \`ready_destination\` text,
    FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade,
    FOREIGN KEY (\`processed_by\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
  )`,
  `CREATE TABLE IF NOT EXISTS \`sessions\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`token\` text NOT NULL,
    \`user_id\` integer NOT NULL,
    \`expires_at\` integer NOT NULL,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`sessions_token_unique\` ON \`sessions\` (\`token\`)`,
  `CREATE TABLE IF NOT EXISTS \`settings\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`key\` text NOT NULL,
    \`value\` text NOT NULL,
    \`category\` text NOT NULL,
    \`updated_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`updated_by\` integer,
    FOREIGN KEY (\`updated_by\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE no action
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`settings_key_unique\` ON \`settings\` (\`key\`)`,
  `CREATE TABLE IF NOT EXISTS \`sync_jobs\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`instance\` text DEFAULT 'ebook' NOT NULL,
    \`status\` text DEFAULT 'idle' NOT NULL,
    \`total_books\` integer DEFAULT 0 NOT NULL,
    \`processed_books\` integer DEFAULT 0 NOT NULL,
    \`current_log_message\` text,
    \`activity_log\` text,
    \`started_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`completed_at\` integer
  )`,
  `CREATE TABLE IF NOT EXISTS \`user_preferences\` (
    \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    \`user_id\` integer NOT NULL,
    \`genre_weights\` text NOT NULL,
    \`author_preferences\` text NOT NULL,
    \`top_genres\` text NOT NULL,
    \`top_authors\` text NOT NULL,
    \`top_moods\` text NOT NULL,
    \`top_paces\` text NOT NULL,
    \`total_requests\` integer DEFAULT 0 NOT NULL,
    \`last_request_date\` integer,
    \`recommended_popular_books\` text,
    \`recommended_new_books\` text,
    \`recommended_author_books\` text,
    \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
    \`updated_at\` integer DEFAULT (unixepoch()) NOT NULL,
    FOREIGN KEY (\`user_id\`) REFERENCES \`users\`(\`id\`) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS \`user_preferences_user_id_unique\` ON \`user_preferences\` (\`user_id\`)`,
  ...USER_NOTIFICATION_TABLE_STATEMENTS,
]

/**
 * Idempotently creates any missing base tables and indexes on fresh or partial SQLite databases.
 */
export async function bootstrapBaseSchema(
  client: Client,
  log: MigrationLogger = defaultLogger
): Promise<void> {
  for (const statement of BASE_SCHEMA_STATEMENTS) {
    await client.execute(statement)
  }
  log.info('[DB Migration] Verified base schema tables and indexes')
}

/**
 * Idempotently upgrades existing SQLite databases to support dual Bookshelf instances.
 */
export async function applyDualInstanceMigration(
  client: Client,
  log: MigrationLogger = defaultLogger
): Promise<void> {
  // 1. Ensure `instance` column on `requests`
  const requestsInfo = await client.execute(`PRAGMA table_info('requests')`)
  if (requestsInfo.rows.length > 0) {
    const hasInstance = requestsInfo.rows.some(
      (row: Row) => String(row.name) === 'instance'
    )
    if (!hasInstance) {
      await client.execute(
        `ALTER TABLE requests ADD COLUMN instance text DEFAULT 'ebook' NOT NULL`
      )
      log.info('[DB Migration] Added instance column to requests table')
    }
  }

  // 2. Ensure `instance` column on `sync_jobs`
  const syncJobsInfo = await client.execute(`PRAGMA table_info('sync_jobs')`)
  if (syncJobsInfo.rows.length > 0) {
    const hasInstance = syncJobsInfo.rows.some(
      (row: Row) => String(row.name) === 'instance'
    )
    if (!hasInstance) {
      await client.execute(
        `ALTER TABLE sync_jobs ADD COLUMN instance text DEFAULT 'ebook' NOT NULL`
      )
      log.info('[DB Migration] Added instance column to sync_jobs table')
    }
  }

  // 3. Migrate `quality_profile_configs` to composite unique index (instance, profile_id)
  const qpInfo = await client.execute(
    `PRAGMA table_info('quality_profile_configs')`
  )
  if (qpInfo.rows.length > 0) {
    const qpIndexes = await client.execute(
      `PRAGMA index_list('quality_profile_configs')`
    )
    const hasCompositeIndex = qpIndexes.rows.some(
      (row: Row) =>
        String(row.name) ===
        'quality_profile_configs_instance_profile_id_unique'
    )
    const hasLegacyUnique = qpIndexes.rows.some(
      (row: Row) =>
        Number(row.unique) === 1 &&
        String(row.name) !==
          'quality_profile_configs_instance_profile_id_unique'
    )
    const hasInstanceCol = qpInfo.rows.some(
      (row: Row) => String(row.name) === 'instance'
    )
    const qpIdCol = qpInfo.rows.find((row: Row) => String(row.name) === 'id')
    const qpEnabledCol = qpInfo.rows.find(
      (row: Row) => String(row.name) === 'enabled'
    )
    const hasLegacyDdlMismatch =
      Number(qpIdCol?.notnull ?? 0) === 0 ||
      String(qpEnabledCol?.dflt_value ?? '') === '1'

    if (
      hasInstanceCol &&
      !hasLegacyUnique &&
      !hasCompositeIndex &&
      !hasLegacyDdlMismatch
    ) {
      await client.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS \`quality_profile_configs_instance_profile_id_unique\` ON \`quality_profile_configs\` (\`instance\`,\`profile_id\`)`
      )
      log.info(
        '[DB Migration] Ensured composite unique index on quality_profile_configs'
      )
    } else if (
      !hasCompositeIndex ||
      hasLegacyUnique ||
      !hasInstanceCol ||
      hasLegacyDdlMismatch
    ) {
      const instanceSelect = hasInstanceCol
        ? `COALESCE(instance, 'ebook')`
        : `'ebook'`
      await client.batch(
        [
          `CREATE TABLE quality_profile_configs_new (
            \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
            \`instance\` text DEFAULT 'ebook' NOT NULL,
            \`profile_id\` integer NOT NULL,
            \`profile_name\` text NOT NULL,
            \`enabled\` integer DEFAULT true NOT NULL,
            \`order_index\` integer NOT NULL,
            \`created_at\` integer DEFAULT (unixepoch()) NOT NULL,
            \`updated_at\` integer DEFAULT (unixepoch()) NOT NULL
          )`,
          `INSERT INTO quality_profile_configs_new (id, instance, profile_id, profile_name, enabled, order_index, created_at, updated_at)
           SELECT id, ${instanceSelect}, profile_id, profile_name, enabled, order_index, created_at, updated_at
           FROM quality_profile_configs`,
          `DROP TABLE quality_profile_configs`,
          `ALTER TABLE quality_profile_configs_new RENAME TO quality_profile_configs`,
          `CREATE UNIQUE INDEX IF NOT EXISTS \`quality_profile_configs_instance_profile_id_unique\` ON \`quality_profile_configs\` (\`instance\`,\`profile_id\`)`,
        ],
        'write'
      )
      log.info(
        '[DB Migration] Migrated quality_profile_configs to composite unique index (instance, profile_id)'
      )
    }
  }

  // 4. Migrate `library_books` to composite unique index (instance, foreign_book_id)
  const lbInfo = await client.execute(`PRAGMA table_info('library_books')`)
  if (lbInfo.rows.length > 0) {
    const lbIndexes = await client.execute(
      `PRAGMA index_list('library_books')`
    )
    const hasCompositeIndex = lbIndexes.rows.some(
      (row: Row) =>
        String(row.name) === 'library_books_instance_foreign_book_id_unique'
    )
    const hasLegacyUnique = lbIndexes.rows.some(
      (row: Row) =>
        Number(row.unique) === 1 &&
        String(row.name) !== 'library_books_instance_foreign_book_id_unique'
    )
    const hasInstanceCol = lbInfo.rows.some(
      (row: Row) => String(row.name) === 'instance'
    )
    const lbIdCol = lbInfo.rows.find((row: Row) => String(row.name) === 'id')
    const hasLegacyLbDdlMismatch = Number(lbIdCol?.notnull ?? 0) === 0

    if (
      hasInstanceCol &&
      !hasLegacyUnique &&
      !hasCompositeIndex &&
      !hasLegacyLbDdlMismatch
    ) {
      await client.execute(
        `CREATE UNIQUE INDEX IF NOT EXISTS \`library_books_instance_foreign_book_id_unique\` ON \`library_books\` (\`instance\`,\`foreign_book_id\`)`
      )
      log.info('[DB Migration] Ensured composite unique index on library_books')
    } else if (
      !hasCompositeIndex ||
      hasLegacyUnique ||
      !hasInstanceCol ||
      hasLegacyLbDdlMismatch
    ) {
      const instanceSelect = hasInstanceCol
        ? `COALESCE(instance, 'ebook')`
        : `'ebook'`
      await client.batch(
        [
          `CREATE TABLE library_books_new (
            \`id\` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
            \`instance\` text DEFAULT 'ebook' NOT NULL,
            \`foreign_book_id\` text NOT NULL,
            \`status\` text NOT NULL,
            \`bookshelf_id\` integer,
            \`title\` text DEFAULT '' NOT NULL,
            \`author_name\` text DEFAULT '' NOT NULL
          )`,
          `INSERT INTO library_books_new (id, instance, foreign_book_id, status, bookshelf_id, title, author_name)
           SELECT id, ${instanceSelect}, foreign_book_id, status, bookshelf_id, COALESCE(title, ''), COALESCE(author_name, '')
           FROM library_books`,
          `DROP TABLE library_books`,
          `ALTER TABLE library_books_new RENAME TO library_books`,
          `CREATE UNIQUE INDEX IF NOT EXISTS \`library_books_instance_foreign_book_id_unique\` ON \`library_books\` (\`instance\`,\`foreign_book_id\`)`,
        ],
        'write'
      )
      log.info(
        '[DB Migration] Migrated library_books to composite unique index (instance, foreign_book_id)'
      )
    }
  }

  // 5. Reclassify legacy audio-profile requests from 'ebook' to 'audiobook'
  if (qpInfo.rows.length > 0 && requestsInfo.rows.length > 0) {
    const qpRows = await client.execute(
      `SELECT instance, profile_id, profile_name FROM quality_profile_configs`
    )
    for (const row of qpRows.rows) {
      const rowInstance = String(row.instance || 'ebook')
      const profileName = String(row.profile_name || '')
      const profileId = Number(row.profile_id)

      if (
        rowInstance === 'ebook' &&
        isAudioProfileName(profileName) &&
        Number.isFinite(profileId)
      ) {
        const updateRes = await client.execute({
          sql: `UPDATE requests SET instance = 'audiobook' WHERE instance = 'ebook' AND quality_profile_id = ?`,
          args: [profileId],
        })
        if (updateRes.rowsAffected > 0) {
          log.info(
            '[DB Migration] Reclassified legacy audio-profile requests to audiobook instance',
            {
              profileId,
              profileName,
              migratedRequests: updateRes.rowsAffected,
            }
          )
        }
      }
    }
  }
}

/**
 * Idempotently upgrades existing SQLite databases with Send to Kindle columns
 * and resets any interrupted 'processing' deliveries back to 'pending' on boot.
 */
export async function applyKindleMigration(
  client: Client,
  log: MigrationLogger = defaultLogger
): Promise<void> {
  // 1. Ensure Kindle columns on `users`
  const usersInfo = await client.execute(`PRAGMA table_info('users')`)
  if (usersInfo.rows.length > 0) {
    const userCols = new Set(usersInfo.rows.map((row: Row) => String(row.name)))

    if (!userCols.has('kindle_email')) {
      await client.execute(`ALTER TABLE users ADD COLUMN kindle_email text`)
      log.info('[DB Migration] Added kindle_email column to users table')
    }

    if (!userCols.has('auto_send_to_kindle')) {
      await client.execute(
        `ALTER TABLE users ADD COLUMN auto_send_to_kindle integer DEFAULT false NOT NULL`
      )
      log.info('[DB Migration] Added auto_send_to_kindle column to users table')
    }
  }

  // 2. Ensure Kindle columns on `requests` + cold-boot crash recovery
  const requestsInfo = await client.execute(`PRAGMA table_info('requests')`)
  if (requestsInfo.rows.length > 0) {
    const requestCols = new Set(
      requestsInfo.rows.map((row: Row) => String(row.name))
    )

    if (!requestCols.has('send_to_kindle')) {
      await client.execute(
        `ALTER TABLE requests ADD COLUMN send_to_kindle integer DEFAULT false NOT NULL`
      )
      log.info('[DB Migration] Added send_to_kindle column to requests table')
    }

    if (!requestCols.has('kindle_delivery_status')) {
      await client.execute(
        `ALTER TABLE requests ADD COLUMN kindle_delivery_status text DEFAULT 'none' NOT NULL`
      )
      log.info(
        '[DB Migration] Added kindle_delivery_status column to requests table'
      )
    }

    if (!requestCols.has('kindle_sent_at')) {
      await client.execute(
        `ALTER TABLE requests ADD COLUMN kindle_sent_at integer`
      )
      log.info('[DB Migration] Added kindle_sent_at column to requests table')
    }

    if (!requestCols.has('kindle_error')) {
      await client.execute(`ALTER TABLE requests ADD COLUMN kindle_error text`)
      log.info('[DB Migration] Added kindle_error column to requests table')
    }

    if (!requestCols.has('kindle_attempts')) {
      await client.execute(
        `ALTER TABLE requests ADD COLUMN kindle_attempts integer DEFAULT 0 NOT NULL`
      )
      log.info('[DB Migration] Added kindle_attempts column to requests table')
    }

    // Cold-boot crash recovery: reset any interrupted 'processing' deliveries to 'pending'
    const resetResult = await client.execute(
      `UPDATE requests SET kindle_delivery_status = 'pending' WHERE kindle_delivery_status = 'processing'`
    )
    if (resetResult.rowsAffected > 0) {
      log.info('[DB Migration] Reset interrupted Kindle deliveries to pending', {
        recoveredCount: resetResult.rowsAffected,
      })
    }
  }
}

/**
 * Idempotent migration adding per-user `auto_approve` preference (defaults to false for all users).
 */
export async function applyAutoApproveMigration(
  client: Client,
  log: MigrationLogger = defaultLogger
): Promise<void> {
  const usersInfo = await client.execute(`PRAGMA table_info('users')`)
  if (usersInfo.rows.length === 0) return

  const userCols = new Set(usersInfo.rows.map((row: Row) => String(row.name)))
  if (!userCols.has('auto_approve')) {
    await client.execute(
      `ALTER TABLE users ADD COLUMN auto_approve integer DEFAULT false NOT NULL`
    )
    log.info('[DB Migration] Added auto_approve column to users table')
  }
}

/**
 * Idempotent migration for cross-platform user notifications:
 * push subscription + per-user rule tables, global push/email settings,
 * and one-time destination-ready tracking on requests.
 */
export async function applyUserNotificationsMigration(
  client: Client,
  log: MigrationLogger = defaultLogger
): Promise<void> {
  for (const statement of USER_NOTIFICATION_TABLE_STATEMENTS) {
    await client.execute(statement)
  }

  const settingsInfo = await client.execute(`PRAGMA table_info('notification_settings')`)
  if (settingsInfo.rows.length > 0) {
    const cols = new Set(settingsInfo.rows.map((row: Row) => String(row.name)))
    if (!cols.has('push_enabled')) {
      await client.execute(
        `ALTER TABLE notification_settings ADD COLUMN push_enabled integer DEFAULT true NOT NULL`
      )
      log.info('[DB Migration] Added push_enabled column to notification_settings table')
    }
    if (!cols.has('email_enabled')) {
      await client.execute(
        `ALTER TABLE notification_settings ADD COLUMN email_enabled integer DEFAULT false NOT NULL`
      )
      log.info('[DB Migration] Added email_enabled column to notification_settings table')
    }
    if (!cols.has('public_url')) {
      await client.execute(`ALTER TABLE notification_settings ADD COLUMN public_url text`)
      log.info('[DB Migration] Added public_url column to notification_settings table')
    }
  }

  const requestsInfo = await client.execute(`PRAGMA table_info('requests')`)
  if (requestsInfo.rows.length > 0) {
    const cols = new Set(requestsInfo.rows.map((row: Row) => String(row.name)))
    if (!cols.has('notified_available_at')) {
      await client.execute(`ALTER TABLE requests ADD COLUMN notified_available_at integer`)
      // Mark every already-available request as notified so upgrades never replay historical alerts
      const backfill = await client.execute(
        `UPDATE requests SET notified_available_at = unixepoch() WHERE status IN ('available', 'Available')`
      )
      log.info('[DB Migration] Added notified_available_at column to requests table', {
        backfilledAvailableRequests: backfill.rowsAffected,
      })
    }
    if (!cols.has('ready_destination')) {
      await client.execute(`ALTER TABLE requests ADD COLUMN ready_destination text`)
      log.info('[DB Migration] Added ready_destination column to requests table')
    }
  }

  const prefsInfo = await client.execute(`PRAGMA table_info('user_notification_preferences')`)
  if (prefsInfo.rows.length > 0) {
    const prefsCols = new Set(prefsInfo.rows.map((row: Row) => String(row.name)))
    const addedReady = !prefsCols.has('notify_kindle_ready')
    const addedAdminRequests = !prefsCols.has('notify_admin_new_requests')
    const addedAdminErrors = !prefsCols.has('notify_admin_bookshelf_errors')

    const granularColumns: ReadonlyArray<[string, 'true' | 'false']> = [
      ['notify_kindle_ready', 'true'],
      ['notify_booklore_ready', 'true'],
      ['notify_audiobook_ready', 'true'],
      ['confirm_audiobookshelf', 'true'],
      ['notify_request_approved', 'false'],
      ['notify_request_declined', 'true'],
      ['notify_kindle_failure', 'true'],
      ['notify_admin_new_requests', 'true'],
      ['notify_admin_cancelled_requests', 'true'],
      ['notify_admin_bookshelf_errors', 'true'],
      ['notify_admin_kindle_errors', 'true'],
      ['notify_admin_unverified', 'true'],
    ]

    for (const [col, defaultValue] of granularColumns) {
      if (!prefsCols.has(col)) {
        await client.execute(
          `ALTER TABLE user_notification_preferences ADD COLUMN ${col} integer DEFAULT ${defaultValue} NOT NULL`
        )
        log.info(`[DB Migration] Added ${col} column to user_notification_preferences table`)
      }
    }

    if (addedReady) {
      await client.execute(
        `UPDATE user_notification_preferences SET notify_kindle_ready = notify_ready, notify_booklore_ready = notify_ready, notify_audiobook_ready = notify_ready WHERE notify_ready = 0`
      )
    }
    if (addedAdminRequests) {
      await client.execute(
        `UPDATE user_notification_preferences SET notify_admin_new_requests = notify_admin_requests, notify_admin_cancelled_requests = notify_admin_requests WHERE notify_admin_requests = 0`
      )
    }
    if (addedAdminErrors) {
      await client.execute(
        `UPDATE user_notification_preferences SET notify_admin_bookshelf_errors = notify_admin_errors, notify_admin_kindle_errors = notify_admin_errors, notify_admin_unverified = notify_admin_errors WHERE notify_admin_errors = 0`
      )
    }
  }
}

/**
 * Runs all startup schema bootstrap and idempotent upgrade migrations in order.
 * Errors propagate so CLI startup fails closed rather than booting with a broken schema.
 */
export async function runAllStartupMigrations(
  client: Client,
  log: MigrationLogger = defaultLogger
): Promise<void> {
  await bootstrapBaseSchema(client, log)
  await applyDualInstanceMigration(client, log)
  await applyKindleMigration(client, log)
  await applyAutoApproveMigration(client, log)
  await applyUserNotificationsMigration(client, log)
}

export const config = { runtime: 'nodejs' }

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { logger, setLogLevel } = await import('./lib/utils/logger')
    logger.info('Initializing instrumentation: Node.js runtime detected.')

    // Avoid running in Vercel Edge / build phase
    if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PHASE === 'phase-production-build') {
      return
    }

    // Ensure the config directory exists before trying to open DB
    const path = await import('path')
    const fs = await import('fs')
    const configDir = path.join(process.cwd(), 'config')
    if (!fs.existsSync(configDir)) {
      fs.mkdirSync(configDir, { recursive: true })
    }

    // Ensure base SQLite tables exist on fresh databases (e.g. local dev)
    try {
      const { libsqlClient } = await import('./lib/db')
      const { bootstrapBaseSchema } = await import('./lib/db/schema-migrations')
      await bootstrapBaseSchema(libsqlClient, logger)
    } catch (baseSchemaError) {
      logger.warn('Failed to run startup base schema check', {
        error:
          baseSchemaError instanceof Error
            ? baseSchemaError.message
            : String(baseSchemaError),
      })
    }

    // Ensure SQLite schema supports dual Bookshelf instances (ebook & audiobook)
    try {
      const { ensureDualInstanceSchema } = await import('./lib/db/ensure-dual-instance-schema')
      await ensureDualInstanceSchema()
    } catch (migrationError) {
      logger.warn('Failed to run startup dual-instance schema check', {
        error: migrationError instanceof Error ? migrationError.message : String(migrationError),
      })
    }

    // Encrypt plain-text Bookshelf API keys left by older builds (safe to repeat)
    try {
      const { encryptLegacyBookshelfApiKeys } = await import('./lib/services/bookshelf/instance-config')
      const upgraded = await encryptLegacyBookshelfApiKeys()
      if (upgraded > 0) {
        logger.info(`Encrypted ${upgraded} legacy Bookshelf API keys`)
      }
    } catch (keyEncryptionError) {
      logger.warn('Failed to encrypt legacy Bookshelf API keys', {
        error: keyEncryptionError instanceof Error ? keyEncryptionError.message : String(keyEncryptionError),
      })
    }

    // Ensure SQLite schema supports Send to Kindle columns & cold-boot crash recovery
    try {
      const { ensureKindleSchema } = await import('./lib/db/ensure-kindle-schema')
      await ensureKindleSchema()
    } catch (kindleMigrationError) {
      logger.warn('Failed to run startup Kindle schema check', {
        error:
          kindleMigrationError instanceof Error
            ? kindleMigrationError.message
            : String(kindleMigrationError),
      })
    }

    // Ensure SQLite schema supports per-user auto-approve column
    try {
      const { libsqlClient } = await import('./lib/db')
      const { applyAutoApproveMigration } = await import('./lib/db/schema-migrations')
      await applyAutoApproveMigration(libsqlClient, logger)
    } catch (autoApproveMigrationError) {
      logger.warn('Failed to run startup auto-approve schema check', {
        error:
          autoApproveMigrationError instanceof Error
            ? autoApproveMigrationError.message
            : String(autoApproveMigrationError),
      })
    }

    // Ensure SQLite schema supports cross-platform user notifications and VAPID push keys exist
    try {
      const { libsqlClient } = await import('./lib/db')
      const { applyUserNotificationsMigration } = await import('./lib/db/schema-migrations')
      await applyUserNotificationsMigration(libsqlClient, logger)
      const { getVapidKeys } = await import('./lib/services/push.service')
      await getVapidKeys()
    } catch (notificationsMigrationError) {
      logger.warn('Failed to run startup user notifications schema check', {
        error:
          notificationsMigrationError instanceof Error
            ? notificationsMigrationError.message
            : String(notificationsMigrationError),
      })
    }

    // Hydrate persisted log_level setting from SQLite on server startup
    try {
      const { db, settings } = await import('./lib/db')
      const { eq } = await import('drizzle-orm')
      const logLevelSetting = await db
        .select()
        .from(settings)
        .where(eq(settings.key, 'log_level'))
        .limit(1)

      if (logLevelSetting[0]?.value) {
        setLogLevel(logLevelSetting[0].value)
        logger.debug('Hydrated log level from database settings', {
          level: logLevelSetting[0].value,
        })
      }
    } catch {
      // Silently ignore if database tables are not yet migrated at boot
    }

    // Initialize polling interval (ensure singleton behavior in dev)
    const { SyncService } = await import('./lib/services/sync.service')
    const intervalMinutes = parseInt(process.env.SYNC_INTERVAL_MINUTES || '15', 10) || 15
    const intervalMs = intervalMinutes * 60 * 1000

    // Cast globalThis to any to handle custom property
    const globalAny = globalThis as any

    if (!globalAny.__mimirr_sync_interval) {
      logger.info(`Starting background sync polling engine. Interval: ${intervalMinutes} minutes.`)

      // Do not block initialization, run first sync asynchronously
      setTimeout(() => {
        SyncService.runBackgroundSync().catch(err => {
          logger.error('Error in initial background sync run', { error: err })
        })
      }, 5000) // Small delay to allow server to fully boot

      globalAny.__mimirr_sync_interval = setInterval(() => {
        SyncService.runBackgroundSync().catch(err => {
          logger.error('Error in scheduled background sync run', { error: err })
        })
      }, intervalMs)
    }

    // Initialize frequent lightweight active request poller (every 2 minutes)
    if (!globalAny.__mimirr_request_poll_interval) {
      const requestPollIntervalMs = 2 * 60 * 1000 // 2 minutes
      logger.info('Starting active request target poller. Interval: 2 minutes.')

      globalAny.__mimirr_request_poll_interval = setInterval(() => {
        import('./lib/services/request.service').then(({ RequestService }) => {
          RequestService.targetPollActiveRequests()
            .catch(err => {
              logger.error('Error in scheduled request target polling', { error: err })
            })
            .then(() => import('./lib/services/ready-alert.service'))
            .then(({ ReadyAlertService }) => ReadyAlertService.processReadyAlerts())
            .catch(err => {
              logger.error('Error in scheduled destination-ready alert sweep', { error: err })
            })
        }).catch(err => {
          logger.error('Failed to import RequestService for background polling', { error: err })
        })
      }, requestPollIntervalMs)
    }
  }
}

export async function onRequestError(
  err: { digest?: string } & Error,
  request: {
    path: string
    method: string
    headers: { [key: string]: string | string[] | undefined }
  },
  context: {
    routerKind: 'Pages Router' | 'App Router'
    routePath: string
    routeType: 'render' | 'route' | 'action' | 'middleware'
  }
): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { logger } = await import('./lib/utils/logger')
    logger.error('Unhandled Next.js server request error', {
      err,
      path: request.path,
      method: request.method,
      routePath: context?.routePath,
      routeType: context?.routeType,
    })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, handleAuthError } from '@/lib/middleware/auth.middleware'
import { db, settings } from '@/lib/db'
import { bookshelfSettingsSchema } from '@/lib/utils/validation'
import { BookshelfService } from '@/lib/services/bookshelf.service'
import {
  getInstanceConfig,
  INSTANCE_SETTINGS_MAP,
  parseBookshelfInstance,
} from '@/lib/services/bookshelf/instance-config'
import { logger } from '@/lib/utils/logger'
import { encrypt } from '@/lib/crypto'

export const dynamic = 'force-dynamic'

/**
 * GET /api/settings/bookshelf - Get Bookshelf configuration
 */
async function getHandler(request: NextRequest) {
  try {
    await requireAdmin(request)

    const instance = parseBookshelfInstance(
      request.nextUrl.searchParams.get('instance')
    )
    const cfg = await getInstanceConfig(instance)

    return NextResponse.json({
      instance,
      url: cfg.url,
      hasApiKey: cfg.hasApiKey,
      configured: cfg.configured,
    })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Get Bookshelf settings error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to retrieve settings' },
      { status: 500 }
    )
  }
}

/**
 * POST /api/settings/bookshelf - Update Bookshelf configuration
 */
async function postHandler(request: NextRequest) {
  try {
    const user = await requireAdmin(request)
    const body = await request.json()

    // Validate input
    const validatedData = bookshelfSettingsSchema.parse(body)
    const instance = parseBookshelfInstance(
      body.instance ?? request.nextUrl.searchParams.get('instance')
    )
    const meta = INSTANCE_SETTINGS_MAP[instance]
    const newApiKey = validatedData.apiKey?.trim() || ''

    let effectiveApiKey = newApiKey

    // If API key is omitted, fall back to the stored key for this instance
    if (!effectiveApiKey) {
      const existingCfg = await getInstanceConfig(instance)
      effectiveApiKey = existingCfg.apiKey

      if (!effectiveApiKey) {
        return NextResponse.json(
          { error: 'API key is required but no existing API key was found.' },
          { status: 400 }
        )
      }
    }

    // Test connection
    const isConnected = await BookshelfService.testConnection({
      url: validatedData.url,
      apiKey: effectiveApiKey,
    })

    if (!isConnected) {
      return NextResponse.json(
        { error: `Failed to connect to ${meta.label}. Please check your URL and API key.` },
        { status: 400 }
      )
    }

    const now = new Date()

    // Upsert URL setting
    await db
      .insert(settings)
      .values({
        key: meta.urlKey,
        value: validatedData.url,
        category: meta.category,
        updatedAt: now,
        updatedBy: user.userId,
      })
      .onConflictDoUpdate({
        target: settings.key,
        set: {
          value: validatedData.url,
          category: meta.category,
          updatedAt: now,
          updatedBy: user.userId,
        },
      })

    // Upsert API key setting (encrypted at rest) - only if a new API key was provided
    if (newApiKey) {
      const encryptedApiKey = encrypt(newApiKey)
      await db
        .insert(settings)
        .values({
          key: meta.apiKeyKey,
          value: encryptedApiKey,
          category: meta.category,
          updatedAt: now,
          updatedBy: user.userId,
        })
        .onConflictDoUpdate({
          target: settings.key,
          set: {
            value: encryptedApiKey,
            category: meta.category,
            updatedAt: now,
            updatedBy: user.userId,
          },
        })
    }

    // Sync quality profiles from Bookshelf for this instance
    try {
      await BookshelfService.syncQualityProfiles(
        {
          url: validatedData.url,
          apiKey: effectiveApiKey,
        },
        instance
      )
    } catch (syncError) {
      // Log but don't fail the request - profiles can be synced later
      logger.error('Failed to sync quality profiles', { instance, error: syncError })
    }

    logger.info('Bookshelf settings updated. Triggering auto-scan in background.', {
      userId: user.userId,
      instance,
    })

    // Auto-Scan on Connect: Fire-and-forget background sync for this instance
    import('@/lib/services/sync.service').then(({ SyncService }) => {
      SyncService.runBackgroundSync(instance).catch(err => {
        logger.error('Failed to trigger background auto-scan after configuration update', { instance, error: err })
      })
    })

    return NextResponse.json({
      message: `${meta.label} configured successfully`,
      instance,
      url: validatedData.url,
    })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    if (error instanceof Error) {
      logger.error('Update Bookshelf settings error', { error: error.message })
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    logger.error('Unexpected update settings error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to update settings' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)
export const POST = withLogging(postHandler)

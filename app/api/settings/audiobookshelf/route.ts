import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, handleAuthError } from '@/lib/middleware/auth.middleware'
import {
  AudiobookshelfService,
  audiobookshelfSettingsSchema,
} from '@/lib/services/audiobookshelf.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * GET /api/settings/audiobookshelf - Masked Audiobookshelf connection settings (admin only)
 */
async function getHandler(request: NextRequest) {
  try {
    await requireAdmin(request)
    const { apiKey: _omit, ...masked } = await AudiobookshelfService.getConfig()
    return NextResponse.json(masked)
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to load Audiobookshelf settings', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to load Audiobookshelf settings' }, { status: 500 })
  }
}

/**
 * POST /api/settings/audiobookshelf - Test and save Audiobookshelf connection settings (admin only)
 */
async function postHandler(request: NextRequest) {
  try {
    const admin = await requireAdmin(request)
    const parsed = audiobookshelfSettingsSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.errors[0]?.message || 'Invalid input', details: parsed.error.errors },
        { status: 400 }
      )
    }

    const input = parsed.data
    const existing = await AudiobookshelfService.getConfig()
    const effectiveKey = input.apiKey || existing.apiKey

    if (input.enabled) {
      if (!effectiveKey) {
        return NextResponse.json({ error: 'API key is required' }, { status: 400 })
      }
      if (!input.libraryId) {
        return NextResponse.json({ error: 'Choose a library' }, { status: 400 })
      }
      try {
        const libraries = await AudiobookshelfService.listLibraries({ url: input.url, apiKey: effectiveKey })
        if (!libraries.some((l) => l.id === input.libraryId)) {
          return NextResponse.json(
            { error: 'That library was not found on this Audiobookshelf server' },
            { status: 400 }
          )
        }
      } catch (connError) {
        return NextResponse.json(
          { error: connError instanceof Error ? connError.message : 'Could not connect to Audiobookshelf' },
          { status: 400 }
        )
      }
    }

    const saved = await AudiobookshelfService.saveConfig(input, admin.userId)
    logger.info('Audiobookshelf settings updated', { userId: admin.userId, enabled: saved.enabled })
    return NextResponse.json(saved)
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to save Audiobookshelf settings', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to save Audiobookshelf settings' }, { status: 500 })
  }
}

export const GET = withLogging(getHandler)
export const POST = withLogging(postHandler)

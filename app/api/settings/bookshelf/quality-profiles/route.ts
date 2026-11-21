import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, handleAuthError } from '@/lib/middleware/auth.middleware'
import { BookshelfService } from '@/lib/services/bookshelf.service'
import { parseBookshelfInstance } from '@/lib/services/bookshelf/instance-config'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * GET /api/settings/bookshelf/quality-profiles - Get quality profile configurations
 */
async function getHandler(request: NextRequest) {
  try {
    await requireAdmin(request)

    const instance = parseBookshelfInstance(
      request.nextUrl.searchParams.get('instance')
    )
    const configs = await BookshelfService.getQualityProfileConfigs(instance)

    return NextResponse.json({ instance, profiles: configs })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Get quality profile configs error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to retrieve quality profiles' },
      { status: 500 }
    )
  }
}

/**
 * PATCH /api/settings/bookshelf/quality-profiles - Update quality profile configuration
 */
async function patchHandler(request: NextRequest) {
  try {
    await requireAdmin(request)
    const body = await request.json()

    const { profileId, enabled, orderIndex } = body
    const instance = parseBookshelfInstance(
      body.instance ?? request.nextUrl.searchParams.get('instance')
    )

    if (!profileId) {
      return NextResponse.json(
        { error: 'Profile ID is required' },
        { status: 400 }
      )
    }

    const updates: { enabled?: boolean; orderIndex?: number } = {}
    if (typeof enabled === 'boolean') updates.enabled = enabled
    if (typeof orderIndex === 'number') updates.orderIndex = orderIndex

    await BookshelfService.updateQualityProfileConfig(profileId, updates, instance)

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Update quality profile config error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to update quality profile' },
      { status: 500 }
    )
  }
}

/**
 * POST /api/settings/bookshelf/quality-profiles - Reorder quality profiles
 */
async function postHandler(request: NextRequest) {
  try {
    await requireAdmin(request)
    const body = await request.json()

    const { orderedProfileIds } = body
    const instance = parseBookshelfInstance(
      body.instance ?? request.nextUrl.searchParams.get('instance')
    )

    if (!Array.isArray(orderedProfileIds)) {
      return NextResponse.json(
        { error: 'orderedProfileIds must be an array' },
        { status: 400 }
      )
    }

    await BookshelfService.reorderQualityProfiles(orderedProfileIds, instance)

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Reorder quality profiles error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to reorder quality profiles' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)
export const PATCH = withLogging(patchHandler)
export const POST = withLogging(postHandler)

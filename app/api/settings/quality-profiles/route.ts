import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { BookshelfService } from '@/lib/services/bookshelf.service'
import { getConfiguredInstances } from '@/lib/services/bookshelf/instance-config'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * GET /api/settings/quality-profiles - Get enabled quality profiles in order
 * This endpoint returns only enabled profiles from configured instances sorted by order for use in request forms
 */
async function getHandler(request: NextRequest) {
  try {
    // Require authentication
    await requireAuth(request)

    const configured = await getConfiguredInstances()
    const instancesToFetch = configured.map((c) => c.instance)

    // Fetch enabled quality profiles in order from database for all configured instances
    const profiles = await BookshelfService.getEnabledQualityProfiles(instancesToFetch)

    return NextResponse.json({ profiles })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Get quality profiles API error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to fetch quality profiles' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)

import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { BookshelfService } from '@/lib/services/bookshelf.service'
import {
  getConfiguredInstances,
  isInstanceSynced,
} from '@/lib/services/bookshelf/instance-config'
import type { BookshelfInstance } from '@/lib/db'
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
    const activeInstances: BookshelfInstance[] = []
    for (const cfg of configured) {
      if (await isInstanceSynced(cfg.instance)) {
        activeInstances.push(cfg.instance)
      }
    }

    // Fallback: if configured instances exist but none have completed sync yet,
    // still return configured instances' profiles so UI can display them while locked
    const instancesToFetch =
      activeInstances.length > 0
        ? activeInstances
        : configured.map((c) => c.instance)

    // Fetch enabled quality profiles in order from database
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

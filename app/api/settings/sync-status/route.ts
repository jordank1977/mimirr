import { NextRequest, NextResponse } from 'next/server'
import {
  getInstanceConfig,
  isInstanceSynced,
} from '@/lib/services/bookshelf/instance-config'
import { logger } from '@/lib/utils/logger'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { withLogging } from '@/lib/middleware/logging.middleware'

export const dynamic = 'force-dynamic'

async function getHandler(request: NextRequest) {
  try {
    // Require authentication to fetch sync status
    await requireAuth(request)

    const [ebookCfg, audiobookCfg, ebookSynced, audiobookSynced] =
      await Promise.all([
        getInstanceConfig('ebook'),
        getInstanceConfig('audiobook'),
        isInstanceSynced('ebook'),
        isInstanceSynced('audiobook'),
      ])

    const isBookshelfConfigured = ebookCfg.configured || audiobookCfg.configured
    const isSyncCompleted =
      (ebookCfg.configured && ebookSynced) ||
      (audiobookCfg.configured && audiobookSynced)

    return NextResponse.json({
      isBookshelfConfigured,
      isSyncCompleted,
      instances: {
        ebook: {
          isConfigured: ebookCfg.configured,
          isSyncCompleted: ebookCfg.configured && ebookSynced,
        },
        audiobook: {
          isConfigured: audiobookCfg.configured,
          isSyncCompleted: audiobookCfg.configured && audiobookSynced,
        },
      },
    })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Failed to get sync status', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)

import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { NotificationService } from '@/lib/services/notification.service'
import { getVapidKeys } from '@/lib/services/push.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * GET /api/notifications/push/public-key - VAPID public key for browser subscription
 */
async function getHandler(request: NextRequest) {
  try {
    await requireAuth(request)
    const [keys, settings] = await Promise.all([getVapidKeys(), NotificationService.getSettings()])
    return NextResponse.json({
      publicKey: keys.publicKey,
      pushEnabled: settings?.pushEnabled !== false,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to load VAPID public key', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to load push key' }, { status: 500 })
  }
}

export const GET = withLogging(getHandler)

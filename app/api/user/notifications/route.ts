import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { NotificationService } from '@/lib/services/notification.service'
import { getNotificationAccount } from '@/lib/services/notification-account.service'
import { userNotificationRulesSchema } from '@/lib/utils/validation'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * GET /api/user/notifications - Signed-in user's notification rules and devices
 */
async function getHandler(request: NextRequest) {
  try {
    const user = await requireAuth(request)
    const account = await getNotificationAccount(user.userId)
    if (!account) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }
    return NextResponse.json({ account })
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to load notification preferences', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to load notification preferences' }, { status: 500 })
  }
}

/**
 * PATCH /api/user/notifications - Update the signed-in user's notification rules
 */
async function patchHandler(request: NextRequest) {
  try {
    const user = await requireAuth(request)
    const parsed = userNotificationRulesSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid input', details: parsed.error.errors }, { status: 400 })
    }

    await NotificationService.updateUserRules(user.userId, parsed.data)
    const account = await getNotificationAccount(user.userId)
    return NextResponse.json({ account })
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to update notification preferences', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to update notification preferences' }, { status: 500 })
  }
}

export const GET = withLogging(getHandler)
export const PATCH = withLogging(patchHandler)

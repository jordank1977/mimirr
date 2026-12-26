import { NextRequest, NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { db, pushSubscriptions } from '@/lib/db'
import { sendTestAlert } from '@/lib/services/notification-account.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

const testSchema = z
  .object({
    endpoint: z.string().url().max(2048).optional(),
    id: z.number().int().positive().optional(),
  })
  .strict()

/**
 * POST /api/notifications/push/test - Send a test push to this device (endpoint) or one listed device (id)
 */
async function postHandler(request: NextRequest) {
  try {
    const user = await requireAuth(request)
    const parsed = testSchema.safeParse((await request.json().catch(() => ({}))) ?? {})
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid test request' }, { status: 400 })
    }

    const match = parsed.data.id
      ? eq(pushSubscriptions.id, parsed.data.id)
      : parsed.data.endpoint
        ? eq(pushSubscriptions.endpoint, parsed.data.endpoint)
        : null
    if (!match) {
      return NextResponse.json({ error: 'Provide endpoint or id' }, { status: 400 })
    }

    const rows = await db
      .select({ id: pushSubscriptions.id })
      .from(pushSubscriptions)
      .where(and(match, eq(pushSubscriptions.userId, user.userId)))
      .limit(1)
    if (!rows[0]) {
      return NextResponse.json({ error: 'This device is not registered for alerts' }, { status: 404 })
    }

    const result = await sendTestAlert(user.userId, { subscriptionId: rows[0].id })
    if (!result.push || result.push.sent === 0) {
      return NextResponse.json(
        {
          error:
            result.push?.removed
              ? 'The push service reports this device as expired. Turn alerts on again.'
              : 'The push service did not accept the test alert. Check Mimirr logs.',
          result,
        },
        { status: 502 }
      )
    }
    return NextResponse.json({ result })
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to send test push', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to send test alert' }, { status: 500 })
  }
}

export const POST = withLogging(postHandler)

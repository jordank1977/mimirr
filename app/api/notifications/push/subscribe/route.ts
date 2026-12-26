import { NextRequest, NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { db, pushSubscriptions } from '@/lib/db'
import { describeDevice } from '@/lib/services/push.service'
import { pushSubscriptionSchema } from '@/lib/utils/validation'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * POST /api/notifications/push/subscribe - Register or refresh this browser's push subscription
 */
async function postHandler(request: NextRequest) {
  try {
    const user = await requireAuth(request)
    const parsed = pushSubscriptionSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid push subscription', details: parsed.error.errors },
        { status: 400 }
      )
    }

    const { endpoint, keys, appOrigin, standalone } = parsed.data
    const userAgent = (request.headers.get('user-agent') || '').slice(0, 400)
    const deviceLabel = describeDevice(userAgent, Boolean(standalone))
    const origin = new URL(appOrigin).origin
    const values = {
      userId: user.userId,
      p256dh: keys.p256dh.replace(/=+$/, ''),
      auth: keys.auth.replace(/=+$/, ''),
      appOrigin: origin,
      deviceLabel,
      userAgent,
    }

    // A shared household browser re-links its single endpoint to whoever is signed in now
    const saved = await db
      .insert(pushSubscriptions)
      .values({ endpoint, ...values })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values })
      .returning({ id: pushSubscriptions.id })

    logger.info('Registered push subscription', { userId: user.userId, deviceLabel })
    return NextResponse.json({ id: saved[0]?.id, deviceLabel })
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to register push subscription', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to register device' }, { status: 500 })
  }
}

const deleteSchema = z
  .object({
    endpoint: z.string().url().max(2048).optional(),
    id: z.number().int().positive().optional(),
  })
  .strict()
  .refine((v) => Boolean(v.endpoint || v.id), 'Provide endpoint or id')

/**
 * DELETE /api/notifications/push/subscribe - Remove one of the signed-in user's devices
 */
async function deleteHandler(request: NextRequest) {
  try {
    const user = await requireAuth(request)
    const parsed = deleteSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Provide endpoint or id' }, { status: 400 })
    }

    const match = parsed.data.id
      ? eq(pushSubscriptions.id, parsed.data.id)
      : eq(pushSubscriptions.endpoint, parsed.data.endpoint as string)

    const removed = await db
      .delete(pushSubscriptions)
      .where(and(match, eq(pushSubscriptions.userId, user.userId)))
      .returning({ id: pushSubscriptions.id })

    return NextResponse.json({ removed: removed.length })
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Failed to remove push subscription', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Failed to remove device' }, { status: 500 })
  }
}

export const POST = withLogging(postHandler)
export const DELETE = withLogging(deleteHandler)

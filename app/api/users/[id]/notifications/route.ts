import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, handleAuthError } from '@/lib/middleware/auth.middleware'
import { NotificationService } from '@/lib/services/notification.service'
import {
  getNotificationAccount,
  removeDevice,
  sendTestAlert,
} from '@/lib/services/notification-account.service'
import { userNotificationRulesSchema } from '@/lib/utils/validation'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

type RouteContext = { params: Promise<{ id: string }> }

async function resolveTarget(context: RouteContext) {
  const { id } = await context.params
  const userId = Number.parseInt(id, 10)
  if (!Number.isInteger(userId) || userId <= 0) {
    return { ok: false as const, response: NextResponse.json({ error: 'Invalid user ID' }, { status: 400 }) }
  }
  const account = await getNotificationAccount(userId)
  if (!account) {
    return { ok: false as const, response: NextResponse.json({ error: 'User not found' }, { status: 404 }) }
  }
  if (account.username === 'system_sync') {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'System sync account cannot be modified' }, { status: 403 }),
    }
  }
  return { ok: true as const, userId, account }
}

function handleError(error: unknown, action: string) {
  if (error instanceof Error && error.name === 'AuthError') {
    return handleAuthError(error)
  }
  logger.error(`Failed to ${action} user notification settings`, {
    error: error instanceof Error ? error.message : error,
  })
  return NextResponse.json({ error: `Failed to ${action} notification settings` }, { status: 500 })
}

/**
 * GET /api/users/[id]/notifications - Admin view of another user's rules and devices
 */
async function getHandler(request: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(request)
    const target = await resolveTarget(context)
    if (!target.ok) return target.response
    return NextResponse.json({ account: target.account })
  } catch (error) {
    return handleError(error, 'load')
  }
}

/**
 * PATCH /api/users/[id]/notifications - Admin update of another user's rules
 */
async function patchHandler(request: NextRequest, context: RouteContext) {
  try {
    const admin = await requireAdmin(request)
    const target = await resolveTarget(context)
    if (!target.ok) return target.response

    const parsed = userNotificationRulesSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid input', details: parsed.error.errors }, { status: 400 })
    }

    await NotificationService.updateUserRules(target.userId, parsed.data)
    logger.info('Admin updated user notification rules', {
      adminId: admin.userId,
      targetUserId: target.userId,
      changed: Object.keys(parsed.data),
    })
    const account = await getNotificationAccount(target.userId)
    return NextResponse.json({ account })
  } catch (error) {
    return handleError(error, 'update')
  }
}

/**
 * POST /api/users/[id]/notifications - Send a test alert to every enabled channel on the account
 */
async function postHandler(request: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(request)
    const target = await resolveTarget(context)
    if (!target.ok) return target.response
    const result = await sendTestAlert(target.userId)
    return NextResponse.json({ result })
  } catch (error) {
    return handleError(error, 'test')
  }
}

const deleteSchema = z.object({ deviceId: z.number().int().positive() }).strict()

/**
 * DELETE /api/users/[id]/notifications - Remove one registered device from the account
 */
async function deleteHandler(request: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(request)
    const target = await resolveTarget(context)
    if (!target.ok) return target.response

    const parsed = deleteSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Provide deviceId' }, { status: 400 })
    }
    const removed = await removeDevice(target.userId, parsed.data.deviceId)
    if (!removed) {
      return NextResponse.json({ error: 'Device not found on this account' }, { status: 404 })
    }
    const account = await getNotificationAccount(target.userId)
    return NextResponse.json({ account })
  } catch (error) {
    return handleError(error, 'update')
  }
}

export const GET = withLogging(getHandler)
export const PATCH = withLogging(patchHandler)
export const POST = withLogging(postHandler)
export const DELETE = withLogging(deleteHandler)

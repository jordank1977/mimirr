import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, handleAuthError } from '@/lib/middleware/auth.middleware'
import { NotificationService } from '@/lib/services/notification.service'
import { getEmailTransportStatus } from '@/lib/services/email-notification.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

type SettingsRow = NonNullable<Awaited<ReturnType<typeof NotificationService.getSettings>>>

async function toApiShape(settings: SettingsRow | null) {
  const email = await getEmailTransportStatus()
  return {
    discordEnabled: settings?.discordEnabled ?? false,
    discordWebhookUrl: settings?.discordWebhookUrl || '',
    discordBotUsername: settings?.discordBotUsername || 'Mimirr',
    discordBotAvatarUrl: settings?.discordBotAvatarUrl || '',
    notificationTypes: {
      requestApproved: settings?.notifyRequestApproved ?? true,
      requestDeclined: settings?.notifyRequestDeclined ?? true,
      requestAvailable: settings?.notifyRequestAvailable ?? true,
      requestSubmitted: settings?.notifyRequestSubmitted ?? true,
      bookshelfError: settings?.notifyBookshelfError ?? true,
    },
    pushEnabled: settings?.pushEnabled ?? true,
    emailEnabled: settings?.emailEnabled ?? false,
    publicUrl: settings?.publicUrl || '',
    emailAvailable: email.available,
    emailFrom: email.fromEmail,
  }
}

const settingsSchema = z.object({
  discordEnabled: z.boolean().optional(),
  discordWebhookUrl: z.string().max(2000).optional(),
  discordBotUsername: z.string().max(100).optional(),
  discordBotAvatarUrl: z.string().max(2000).optional(),
  notificationTypes: z
    .object({
      requestApproved: z.boolean(),
      requestDeclined: z.boolean(),
      requestAvailable: z.boolean(),
      requestSubmitted: z.boolean(),
      bookshelfError: z.boolean(),
    })
    .optional(),
  pushEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  publicUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === '' || /^https?:\/\/[^\s/]+/i.test(v), 'Public URL must start with http:// or https://')
    .optional(),
})

/**
 * GET /api/settings/notifications - Get notification settings (admin only)
 */
async function getHandler(request: NextRequest) {
  try {
    await requireAdmin(request)
    const settings = await NotificationService.getSettings()
    return NextResponse.json(await toApiShape(settings))
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }

    logger.error('Failed to get notification settings', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to get notification settings' },
      { status: 500 }
    )
  }
}

/**
 * POST /api/settings/notifications - Save notification settings (admin only)
 */
async function postHandler(request: NextRequest) {
  try {
    await requireAdmin(request)

    const parsed = settingsSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.errors[0]?.message || 'Invalid input', details: parsed.error.errors },
        { status: 400 }
      )
    }
    const body = parsed.data

    const updated = await NotificationService.updateSettings({
      discordEnabled: body.discordEnabled,
      discordWebhookUrl: body.discordWebhookUrl,
      discordBotUsername: body.discordBotUsername,
      discordBotAvatarUrl: body.discordBotAvatarUrl,
      notifyRequestApproved: body.notificationTypes?.requestApproved,
      notifyRequestDeclined: body.notificationTypes?.requestDeclined,
      notifyRequestAvailable: body.notificationTypes?.requestAvailable,
      notifyRequestSubmitted: body.notificationTypes?.requestSubmitted,
      notifyBookshelfError: body.notificationTypes?.bookshelfError,
      pushEnabled: body.pushEnabled,
      emailEnabled: body.emailEnabled,
      publicUrl: body.publicUrl === undefined ? undefined : body.publicUrl || null,
    })

    logger.info('Notification settings updated', {
      discordEnabled: updated.discordEnabled,
      pushEnabled: updated.pushEnabled,
      emailEnabled: updated.emailEnabled,
    })

    return NextResponse.json(await toApiShape(updated))
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }

    logger.error('Failed to save notification settings', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to save notification settings' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)
export const POST = withLogging(postHandler)

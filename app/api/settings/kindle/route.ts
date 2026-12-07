import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, AuthError, handleAuthError } from '@/lib/middleware/auth.middleware'
import {
  getAdminMaskedKindleSettings,
  saveKindleSettings,
} from '@/lib/services/kindle/kindle-config'
import { kindleSettingsSchema } from '@/lib/utils/validation'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * GET /api/settings/kindle - Get masked Kindle SMTP and mount configuration (admin only)
 */
async function getHandler(request: NextRequest) {
  try {
    await requireAdmin(request)
    const settings = await getAdminMaskedKindleSettings()
    return NextResponse.json(settings)
  } catch (error) {
    if (error instanceof AuthError) {
      return handleAuthError(error)
    }

    logger.error('Get Kindle settings error', {
      error: error instanceof Error ? error.message : error,
    })
    return NextResponse.json(
      { error: 'Failed to retrieve Kindle settings' },
      { status: 500 }
    )
  }
}

/**
 * POST /api/settings/kindle - Save Kindle SMTP and mount configuration (admin only)
 */
async function postHandler(request: NextRequest) {
  try {
    const user = await requireAdmin(request)
    const body = await request.json()

    const parsed = kindleSettingsSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Invalid Kindle settings',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      )
    }

    const saved = await saveKindleSettings(parsed.data, user.userId)
    return NextResponse.json(saved)
  } catch (error) {
    if (error instanceof AuthError) {
      return handleAuthError(error)
    }

    logger.error('Save Kindle settings error', {
      error: error instanceof Error ? error.message : error,
    })
    return NextResponse.json(
      { error: 'Failed to save Kindle settings' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)
export const POST = withLogging(postHandler)

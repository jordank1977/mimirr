import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, AuthError, handleAuthError } from '@/lib/middleware/auth.middleware'
import { KindleService, KindleDeliveryError } from '@/lib/services/kindle.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

/**
 * POST /api/user/kindle/test - Send a minimal verification EPUB to the authenticated user's saved Kindle address
 */
async function postHandler(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    const result = await KindleService.sendTestKindleDocument(auth.userId)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof AuthError) {
      return handleAuthError(error)
    }
    if (error instanceof KindleDeliveryError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      )
    }

    logger.error('User Kindle test document error', {
      error: error instanceof Error ? error.message : error,
    })
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Failed to send test document to Kindle',
      },
      { status: 502 }
    )
  }
}

export const POST = withLogging(postHandler)

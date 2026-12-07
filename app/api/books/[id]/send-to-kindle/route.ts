import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, AuthError, handleAuthError } from '@/lib/middleware/auth.middleware'
import { RequestService } from '@/lib/services/request.service'
import { KindleService, KindleDeliveryError } from '@/lib/services/kindle.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

const sendToKindleBodySchema = z
  .object({
    requestId: z.number().int().positive().optional(),
    isResend: z.boolean().optional(),
  })
  .strict()

/**
 * POST /api/books/[id]/send-to-kindle - On-demand delivery of an available eBook to the authenticated user's Kindle
 */
async function postHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(request)
    const { id } = await params

    const rawText = await request.text()
    let rawBody: unknown = {}
    if (rawText.trim().length > 0) {
      try {
        rawBody = JSON.parse(rawText)
      } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
      }
    }

    const parsed = sendToKindleBodySchema.safeParse(rawBody)
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Invalid request payload',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      )
    }

    if (parsed.data.requestId !== undefined) {
      const existingRequest = await RequestService.getRequestById(parsed.data.requestId)
      if (!existingRequest) {
        return NextResponse.json({ error: 'Request not found' }, { status: 404 })
      }
      if (existingRequest.userId !== auth.userId && auth.role !== 'admin') {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
    }

    const result = await KindleService.sendBookToUserKindle({
      userId: auth.userId,
      bookId: id,
      requestId: parsed.data.requestId,
      isResend: parsed.data.isResend,
    })

    return NextResponse.json({
      success: true,
      deliveryStatus: result.deliveryStatus,
      repairsApplied: result.repairsApplied,
      message: result.message,
    })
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

    logger.error('On-demand Send to Kindle error', {
      error: error instanceof Error ? error.message : error,
    })
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Failed to send book to Kindle',
      },
      { status: 502 }
    )
  }
}

export const POST = withLogging(postHandler)

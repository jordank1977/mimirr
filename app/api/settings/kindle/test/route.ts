import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, AuthError, handleAuthError } from '@/lib/middleware/auth.middleware'
import { KindleService, KindleDeliveryError } from '@/lib/services/kindle.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

const kindleTestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('smtp'),
    recipientEmail: z.string().trim().email('Valid test recipient email is required'),
    settings: z
      .object({
        smtpHost: z.string().trim().max(255).optional(),
        smtpPort: z.number().int().min(1).max(65535).optional(),
        smtpSecure: z.boolean().optional(),
        smtpUsername: z.string().trim().max(255).optional(),
        smtpPassword: z.string().max(500).optional(),
        fromEmail: z
          .union([z.string().trim().email('Valid From email is required'), z.literal('')])
          .optional(),
        fromName: z.string().trim().max(100).optional(),
      })
      .optional(),
  }),
  z.object({
    action: z.literal('mount'),
    settings: z
      .object({
        bookshelfRemotePathPrefix: z.string().trim().optional(),
        mimirrLocalPathPrefix: z.string().trim().optional(),
      })
      .optional(),
  }),
])

/**
 * POST /api/settings/kindle/test - Admin diagnostics for SMTP relay or local library mount
 */
async function postHandler(request: NextRequest) {
  try {
    await requireAdmin(request)
    const body = await request.json()

    const parsed = kindleTestSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Invalid test request',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      )
    }

    if (parsed.data.action === 'smtp') {
      const result = await KindleService.testSmtpConnection(
        parsed.data.settings,
        parsed.data.recipientEmail
      )
      return NextResponse.json(result)
    }

    const result = await KindleService.verifyLibraryMount(parsed.data.settings)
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

    logger.error('Kindle diagnostic test error', {
      error: error instanceof Error ? error.message : error,
    })
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Kindle diagnostic test failed',
      },
      { status: 502 }
    )
  }
}

export const POST = withLogging(postHandler)

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAdmin, handleAuthError } from '@/lib/middleware/auth.middleware'
import { AudiobookshelfService } from '@/lib/services/audiobookshelf.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

const testSchema = z.object({
  url: z.string().trim().url('Invalid server URL'),
  apiKey: z.string().trim().max(2000).optional(),
})

/**
 * POST /api/settings/audiobookshelf/test - Verify URL + API key and list libraries (admin only)
 */
async function postHandler(request: NextRequest) {
  try {
    await requireAdmin(request)
    const parsed = testSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.errors[0]?.message || 'Invalid input' }, { status: 400 })
    }

    const apiKey = parsed.data.apiKey || (await AudiobookshelfService.getConfig()).apiKey
    if (!apiKey) {
      return NextResponse.json({ error: 'API key is required' }, { status: 400 })
    }

    try {
      const libraries = await AudiobookshelfService.listLibraries({ url: parsed.data.url, apiKey })
      return NextResponse.json({ success: true, libraries })
    } catch (connError) {
      return NextResponse.json(
        { error: connError instanceof Error ? connError.message : 'Could not connect to Audiobookshelf' },
        { status: 400 }
      )
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'AuthError') {
      return handleAuthError(error)
    }
    logger.error('Audiobookshelf connection test failed', { error: error instanceof Error ? error.message : error })
    return NextResponse.json({ error: 'Connection test failed' }, { status: 500 })
  }
}

export const POST = withLogging(postHandler)

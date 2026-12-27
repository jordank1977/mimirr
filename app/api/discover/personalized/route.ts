import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, AuthError, handleAuthError } from '@/lib/middleware/auth.middleware'
import * as RecommendationService from '@/lib/services/recommendation.service'
import { BookService } from '@/lib/services/book.service'
import { logger } from '@/lib/utils/logger'

export const dynamic = 'force-dynamic'

const STALE_PREFERENCES_MS = 12 * 60 * 60 * 1000 // 12 hours

/**
 * GET /api/discover/personalized - Get personalized book recommendations
 * Returns three sections: Popular in your library, New and upcoming, Authors you might like
 */
async function getHandler(request: NextRequest) {
  try {
    const payload = await requireAuth(request)

    const { searchParams } = new URL(request.url)
    const parsedLimit = parseInt(searchParams.get('limit') || '10', 10)
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 50) : 10

    // Check if user has preferences (which means they have requests)
    const prefs = await RecommendationService.getUserPreferences(payload.userId)

    if (!prefs || prefs.totalRequests === 0) {
      if (!prefs) {
        RecommendationService.updateUserPreferences(payload.userId).catch((err) =>
          logger.error('Failed to background initialize preferences', {
            userId: payload.userId,
            error: err instanceof Error ? err.message : err,
          })
        )
      }
      const popularForYou = await RecommendationService.getHouseholdPopularBooks(
        limit,
        payload.userId
      )
      return NextResponse.json({
        hasRequests: false,
        popularForYou,
        newForYou: [],
        authorsForYou: [],
      })
    }

    // Refresh in the background when cached shelves are older than 12 hours
    if (Date.now() - prefs.updatedAt.getTime() > STALE_PREFERENCES_MS) {
      logger.info('Refreshing stale recommendation cache in background', {
        userId: payload.userId,
        updatedAt: prefs.updatedAt,
      })
      RecommendationService.updateUserPreferences(payload.userId).catch(err => 
        logger.error('Failed to background update preferences', { userId: payload.userId, error: err instanceof Error ? err.message : err })
      )
    }

    // Use cached recommendations if available
    let popularForYou: any[] = []
    let newForYou: any[] = []
    let authorsForYou: any[] = []

    if (prefs.recommendedPopularBooks) {
      const bookIds = JSON.parse(prefs.recommendedPopularBooks) as string[]
      const booksMap = await BookService.getBooksByIds(bookIds.slice(0, limit))
      popularForYou = bookIds.slice(0, limit).map(id => booksMap.get(id)).filter(Boolean)
    }

    if (prefs.recommendedNewBooks) {
      const bookIds = JSON.parse(prefs.recommendedNewBooks) as string[]
      const booksMap = await BookService.getBooksByIds(bookIds.slice(0, limit))
      newForYou = bookIds.slice(0, limit).map(id => booksMap.get(id)).filter(Boolean)
    }

    if (prefs.recommendedAuthorBooks) {
      // Authors are stored as JSON array of Author objects
      try {
        const parsedAuthors = JSON.parse(prefs.recommendedAuthorBooks)
        authorsForYou = Array.isArray(parsedAuthors) ? parsedAuthors.slice(0, limit) : []
      } catch (error) {
        logger.error('Failed to parse recommended authors', { error: error instanceof Error ? error.message : error, userId: payload.userId })
        authorsForYou = []
      }
    }

    logger.info('Personalized recommendations generated', {
      userId: payload.userId,
      popularCount: popularForYou.length,
      newCount: newForYou.length,
      authorsCount: authorsForYou.length,
      hasRequests: true,
    })

    const response = {
      hasRequests: true,
      popularForYou,
      newForYou,
      authorsForYou,
    }

    logger.debug('Personalized API response', { response: JSON.stringify(response).substring(0, 200) })

    return NextResponse.json(response)
  } catch (error) {
    if (error instanceof AuthError) {
      return handleAuthError(error)
    }

    logger.error('Failed to get personalized recommendations', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to get personalized recommendations' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)

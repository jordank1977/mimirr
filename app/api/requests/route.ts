import { NextRequest, NextResponse } from 'next/server'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { RequestService } from '@/lib/services/request.service'
import { BookService } from '@/lib/services/book.service'
import { BookshelfService } from '@/lib/services/bookshelf.service'
import { NotificationService } from '@/lib/services/notification.service'
import * as RecommendationService from '@/lib/services/recommendation.service'
import { createRequestSchema, createOnlyThisBookRequestSchema } from '@/lib/utils/validation'
import {
  getInstanceConfig,
  INSTANCE_SETTINGS_MAP,
  isInstanceSynced,
  parseBookshelfInstance,
} from '@/lib/services/bookshelf/instance-config'
import { logger } from '@/lib/utils/logger'
import { db, users, type BookshelfInstance } from '@/lib/db'
import { eq } from 'drizzle-orm'
import { withLogging } from '@/lib/middleware/logging.middleware'

export const dynamic = 'force-dynamic'

/**
 * GET /api/requests - Get user's requests (all requests for admins)
 */
async function getHandler(request: NextRequest) {
  try {
    const user = await requireAuth(request)

    // My Requests always shows only the user's own requests, even for admins
    const requests = await RequestService.getRequestsByUserId(user.userId)

    return NextResponse.json({ requests })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Get requests API error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to retrieve requests' },
      { status: 500 }
    )
  }
}

/**
 * POST /api/requests - Create a new request
 */
async function postHandler(request: NextRequest) {
  try {
    const user = await requireAuth(request)
    const body = await request.json()
    const targetInstance: BookshelfInstance = parseBookshelfInstance(body?.instance)
    const instanceMeta = INSTANCE_SETTINGS_MAP[targetInstance]

    // Ensure target Bookshelf instance is configured and has completed at least one sync
    const [instanceCfg, instanceSynced] = await Promise.all([
      getInstanceConfig(targetInstance),
      isInstanceSynced(targetInstance),
    ])

    if (!instanceCfg.configured) {
      return NextResponse.json(
        { error: `${instanceMeta.label} must be connected before requesting books with this profile. Please ask an admin to configure it.` },
        { status: 403 }
      )
    }

    if (!instanceSynced) {
      return NextResponse.json(
        { error: `Library sync required for ${instanceMeta.label} before requesting books. Please ask an admin to run a scan.` },
        { status: 403 }
      )
    }

    // Look up requesting user's auto-approve flag & username once
    const requestingUserRows = await db
      .select({
        username: users.username,
        autoApprove: users.autoApprove,
      })
      .from(users)
      .where(eq(users.id, user.userId))
      .limit(1)

    const requestingUsername = requestingUserRows[0]?.username || 'Unknown User'
    const shouldAutoApprove = requestingUserRows[0]?.autoApprove === true

    // Check if this is an Only This Book request
    if (body.monitoringOption === 'specificBook') {
      // Validate Only This Book request schema
      const validatedData = createOnlyThisBookRequestSchema.parse(body)
      
      // For Only This Book requests, we'll need to handle the book creation differently
      // This is a simplified implementation - in reality you'd want to create a new book entry
      // and then create the request with that book's ID
      const newRequest = await RequestService.createOnlyThisBookRequest({
        userId: user.userId,
        foreignBookId: validatedData.foreignBookId,
        foreignAuthorId: validatedData.foreignAuthorId,
        title: validatedData.title,
        authorName: validatedData.authorName,
        qualityProfileId: validatedData.qualityProfileId,
        instance: targetInstance,
        notes: validatedData.notes,
        sendToKindle: validatedData.sendToKindle,
        monitoringOption: 'specificBook'
      })

      RecommendationService.updateUserPreferences(user.userId).catch((error) => {
        logger.error('Failed to update user preferences', { error: error instanceof Error ? error.message : error, userId: user.userId })
      })

      if (shouldAutoApprove) {
        try {
          const approvedRequest = await RequestService.approveRequest(
            newRequest.id,
            user.userId,
            { autoApproved: true }
          )
          return NextResponse.json(
            { request: approvedRequest, autoApproved: true },
            { status: 201 }
          )
        } catch (autoApproveError) {
          logger.warn('Auto-approval failed synchronously; falling back to pending request', {
            requestId: newRequest.id,
            userId: user.userId,
            error: autoApproveError instanceof Error ? autoApproveError.message : String(autoApproveError),
          })

          NotificationService.getAdminUserIds()
            .then((adminIds) =>
              NotificationService.sendNotification(
                adminIds,
                'request_submitted',
                'New Book Request',
                validatedData.title,
                validatedData.authorName || 'Unknown Author',
                'No description available',
                undefined,
                requestingUsername,
                'Pending',
                'Unknown',
                '/requests/all'
              )
            )
            .catch((err) => {
              logger.error('Failed to send fallback admin notification for specificBook request', {
                requestId: newRequest.id,
                error: err instanceof Error ? err.message : String(err),
              })
            })
        }
      }

      return NextResponse.json(
        { request: newRequest, autoApproved: false },
        { status: 201 }
      )
    } else {
      // Handle regular request
      const validatedData = createRequestSchema.parse(body)

      // Create request
      const newRequest = await RequestService.createRequest({
        userId: user.userId,
        bookId: validatedData.bookId,
        qualityProfileId: validatedData.qualityProfileId,
        instance: targetInstance,
        notes: validatedData.notes,
        foreignAuthorId: validatedData.foreignAuthorId,
        foreignBookId: validatedData.foreignBookId,
        sendToKindle: validatedData.sendToKindle,
      })

      // Update user preferences based on new request (non-blocking)
      RecommendationService.updateUserPreferences(user.userId).catch((error) => {
        // Log but don't fail the request
        logger.error('Failed to update user preferences', { error: error instanceof Error ? error.message : error, userId: user.userId })
      })

      if (shouldAutoApprove) {
        try {
          const approvedRequest = await RequestService.approveRequest(
            newRequest.id,
            user.userId,
            { autoApproved: true }
          )
          return NextResponse.json(
            { request: approvedRequest, autoApproved: true },
            { status: 201 }
          )
        } catch (autoApproveError) {
          logger.warn('Auto-approval failed synchronously; falling back to pending request', {
            requestId: newRequest.id,
            userId: user.userId,
            error: autoApproveError instanceof Error ? autoApproveError.message : String(autoApproveError),
          })
        }
      }

      // Process notifications in the background
      const processNotifications = async () => {
        try {
          // Get book details for notification
          const book = await BookService.getBookById(validatedData.bookId)
          if (!book) return

          // Get quality profile name from target Bookshelf instance
          let qualityProfileName = 'Unknown'
          try {
            const profiles = await BookshelfService.getQualityProfiles({
              url: instanceCfg.url,
              apiKey: instanceCfg.apiKey,
            })
            const profile = profiles.find(
              (p) => p.id === validatedData.qualityProfileId
            )
            if (profile) qualityProfileName = profile.name
          } catch (error) {
            logger.error('Failed to fetch quality profile', { instance: targetInstance, error: error instanceof Error ? error.message : error })
          }

          // Send notification to admins
          const adminIds = await NotificationService.getAdminUserIds()

          logger.info('Sending notification to admins', {
            adminIds,
            username: requestingUsername,
            bookTitle: book.title,
          })

          await NotificationService.sendNotification(
            adminIds,
            'request_submitted',
            'New Book Request',
            book.title,
            book.author || 'Unknown Author',
            book.description || 'No description available',
            book.coverImage,
            requestingUsername,
            'Pending',
            qualityProfileName,
            '/requests/all'
          )
        } catch (error) {
          logger.error('Background notification error', { error: error instanceof Error ? error.message : error })
        }
      }

      // Fire and forget
      processNotifications().catch((err) =>
        logger.error('Unhandled notification background error', { error: err instanceof Error ? err.message : err })
      )

      return NextResponse.json(
        { request: newRequest, autoApproved: false },
        { status: 201 }
      )
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    if (error instanceof Error) {
      logger.error('Create request API error', { error: error.message })
      return NextResponse.json({ error: error.message }, { status: 400 })
    }

    logger.error('Unexpected create request error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to create request' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)
export const POST = withLogging(postHandler)

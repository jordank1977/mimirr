import { NextRequest, NextResponse } from 'next/server'
import { withLogging } from '@/lib/middleware/logging.middleware'
import { requireAuth, handleAuthError } from '@/lib/middleware/auth.middleware'
import { BookService } from '@/lib/services/book.service'
import { BookshelfService } from '@/lib/services/bookshelf.service'
import { getInstanceConfig } from '@/lib/services/bookshelf/instance-config'
import { getPublicKindleInfo } from '@/lib/services/kindle/kindle-config'
import { logger } from '@/lib/utils/logger'
import { db, requests, libraryBooks, type BookshelfInstance } from '@/lib/db'
import { and, eq, or, inArray, desc } from 'drizzle-orm'
import type { BookInstanceState } from '@/types/bookinfo'
import type { BookFileResource } from '@/types/bookshelf.types'

export const dynamic = 'force-dynamic'

function extractFormatLabel(file: BookFileResource): string | null {
  const qualityName = file.quality?.quality?.name?.trim()
  if (qualityName && qualityName.toLowerCase() !== 'unknown') {
    return qualityName
  }

  const filePath = file.path?.trim()
  if (!filePath) return null

  const baseName = filePath.split(/[\\/]/).pop() || ''
  const dotIndex = baseName.lastIndexOf('.')
  if (dotIndex > 0 && dotIndex < baseName.length - 1) {
    return baseName.slice(dotIndex + 1).toUpperCase()
  }

  return null
}

async function getHandler(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Require authentication
    const payload = await requireAuth(request)

    const { id } = await params

    const book = await BookService.getBookById(id)

    if (!book) {
      return NextResponse.json({ error: 'Book not found' }, { status: 404 })
    }

    // 1. Identify all possible ID aliases for this book
    const idCandidates = Array.from(
      new Set([id, book.foreignBookId].filter((value): value is string => Boolean(value)))
    )
    const idCondition = or(
      inArray(requests.bookId, idCandidates),
      inArray(requests.foreignBookId, idCandidates)
    )

    const resolveInstanceState = async (
      inst: BookshelfInstance
    ): Promise<BookInstanceState> => {
      // Check if this book has been requested by the current user for this instance first
      const userRequest = await db
        .select()
        .from(requests)
        .where(
          and(
            eq(requests.instance, inst),
            eq(requests.userId, payload.userId),
            idCondition
          )
        )
        .orderBy(desc(requests.requestedAt))
        .limit(1)

      // If current user has no request, check for any active system request for this instance
      let matchedRequest = userRequest[0]
      if (!matchedRequest) {
        const anyRequest = await db
          .select()
          .from(requests)
          .where(and(eq(requests.instance, inst), idCondition))
          .orderBy(desc(requests.requestedAt))
          .limit(1)

        if (anyRequest.length > 0) {
          matchedRequest = anyRequest[0]
        }
      }

      let requestStatus: BookInstanceState['requestStatus'] = matchedRequest?.status
      const requestId = matchedRequest?.id
      let qualityProfileId: number | undefined = matchedRequest?.qualityProfileId ?? undefined
      let availableFormat: string | undefined = undefined
      let availableFormats: string[] | undefined = undefined
      let resolvedBookshelfId: number | undefined = matchedRequest?.bookshelfId ?? undefined
      let instanceCfg: Awaited<ReturnType<typeof getInstanceConfig>> | undefined = undefined
      let mimirrState: BookInstanceState['mimirrState'] = 'Unowned'

      // Determine state from existing request
      if (matchedRequest) {
        if (requestStatus === 'pending') {
          mimirrState = 'Requested'
        } else if (
          requestStatus === 'approved' ||
          requestStatus === 'processing' ||
          requestStatus === 'Processing'
        ) {
          mimirrState = 'Processing'
        } else if (requestStatus === 'available' || requestStatus === 'Available') {
          mimirrState = 'Available'
        } else if (requestStatus === 'unreleased' || requestStatus === 'Unreleased') {
          mimirrState = 'Unreleased'
        }
      }

      // If not requested or still unowned, check this instance's Bookshelf library
      if (!matchedRequest || mimirrState === 'Unowned') {
        instanceCfg = await getInstanceConfig(inst)

        if (instanceCfg.configured) {
          try {
            const targetLookupId = book.foreignBookId || id
            const libraryStatus = await BookshelfService.checkBookInLibrary(
              { url: instanceCfg.url, apiKey: instanceCfg.apiKey },
              targetLookupId,
              book.title,
              book.author,
              inst
            )

            if (libraryStatus.exists) {
              if (libraryStatus.bookshelfId && libraryStatus.bookshelfId > 0) {
                resolvedBookshelfId = libraryStatus.bookshelfId
              }
              if (libraryStatus.status === 'available' || libraryStatus.status === 'Available') {
                requestStatus = 'available'
                mimirrState = 'Available'
              } else if (libraryStatus.status === 'unreleased' || libraryStatus.status === 'Unreleased') {
                requestStatus = 'Unreleased'
                mimirrState = 'Unreleased'
              } else if (
                libraryStatus.status === 'monitored' ||
                libraryStatus.status === 'downloading' ||
                libraryStatus.status === 'Processing' ||
                libraryStatus.status === 'processing'
              ) {
                requestStatus = 'processing'
                mimirrState = 'Processing'
              }
              if (mimirrState !== 'Unowned') {
                qualityProfileId = undefined
              }
              if (
                libraryStatus.bookshelfId &&
                (!book.coverImage || book.coverImage.includes('MediaCoverProxy'))
              ) {
                book.coverImage = `/MediaCover/Books/${libraryStatus.bookshelfId}/cover.jpeg`
              }
            }
          } catch (error) {
            // Silently fail - don't block book detail if Bookshelf check fails
            logger.error('Failed to check book in Bookshelf', {
              instance: inst,
              bookId: book.id,
              error: error instanceof Error ? error.message : error,
            })
          }
        }

        // Local libraryBooks fallback if still Unowned
        if (mimirrState === 'Unowned' && idCandidates.length > 0) {
          try {
            const localLibraryMatch = await db
              .select()
              .from(libraryBooks)
              .where(
                and(
                  eq(libraryBooks.instance, inst),
                  inArray(libraryBooks.foreignBookId, idCandidates)
                )
              )
              .limit(1)

            if (localLibraryMatch.length > 0) {
              const item = localLibraryMatch[0]
              if (item.bookshelfId && item.bookshelfId > 0) {
                resolvedBookshelfId = item.bookshelfId
              }
              if (item.status === 'available' || item.status === 'Available') {
                requestStatus = 'available'
                mimirrState = 'Available'
              } else if (item.status === 'unreleased' || item.status === 'Unreleased') {
                requestStatus = 'Unreleased'
                mimirrState = 'Unreleased'
              } else {
                requestStatus = 'processing'
                mimirrState = 'Processing'
              }
              qualityProfileId = undefined
            }
          } catch (localErr) {
            logger.error('Failed to check local libraryBooks', {
              instance: inst,
              error: localErr instanceof Error ? localErr.message : localErr,
            })
          }
        }
      }

      if (mimirrState === 'Available') {
        if (!instanceCfg) {
          instanceCfg = await getInstanceConfig(inst)
        }

        if (!resolvedBookshelfId && idCandidates.length > 0) {
          try {
            const localMatch = await db
              .select({ bookshelfId: libraryBooks.bookshelfId })
              .from(libraryBooks)
              .where(
                and(
                  eq(libraryBooks.instance, inst),
                  inArray(libraryBooks.foreignBookId, idCandidates)
                )
              )
              .limit(1)

            if (localMatch[0]?.bookshelfId && localMatch[0].bookshelfId > 0) {
              resolvedBookshelfId = localMatch[0].bookshelfId
            }
          } catch (localErr) {
            logger.error('Failed to look up local libraryBooks bookshelfId', {
              instance: inst,
              bookId: book.id,
              error: localErr instanceof Error ? localErr.message : localErr,
            })
          }
        }

        const resolvedFormats: string[] = []
        if (instanceCfg.configured && resolvedBookshelfId && resolvedBookshelfId > 0) {
          try {
            const bookFiles = await BookshelfService.getBookFiles(
              { url: instanceCfg.url, apiKey: instanceCfg.apiKey },
              resolvedBookshelfId
            )
            const seen = new Set<string>()
            for (const file of bookFiles) {
              const label = extractFormatLabel(file)
              if (label && !seen.has(label)) {
                seen.add(label)
                resolvedFormats.push(label)
              }
            }
          } catch (error) {
            logger.error('Failed to fetch book file formats from Bookshelf', {
              instance: inst,
              bookId: book.id,
              bookshelfId: resolvedBookshelfId,
              error: error instanceof Error ? error.message : error,
            })
          }
        }

        if (resolvedFormats.length === 0) {
          resolvedFormats.push(inst === 'audiobook' ? 'Audiobook' : 'eBook')
        }

        availableFormats = resolvedFormats
        availableFormat = resolvedFormats.join(', ')
      }

      const userKindleRequest = inst === 'ebook' ? userRequest[0] : undefined

      return {
        mimirrState,
        requestStatus,
        requestId,
        qualityProfileId,
        availableFormat,
        availableFormats,
        ...(userKindleRequest
          ? {
              kindleDeliveryStatus: userKindleRequest.kindleDeliveryStatus,
              kindleSentAt: userKindleRequest.kindleSentAt
                ? userKindleRequest.kindleSentAt.toISOString()
                : null,
              kindleError: userKindleRequest.kindleError ?? null,
            }
          : {}),
      }
    }

    const [ebookState, audiobookState, kindlePublic] = await Promise.all([
      resolveInstanceState('ebook'),
      resolveInstanceState('audiobook'),
      getPublicKindleInfo(),
    ])

    const instanceStates: Record<BookshelfInstance, BookInstanceState> = {
      ebook: ebookState,
      audiobook: audiobookState,
    }

    const primaryState =
      ebookState.mimirrState !== 'Unowned' || ebookState.requestStatus
        ? ebookState
        : audiobookState

    const isbn = book.isbn13 || book.isbn
    if (isbn) {
      if (book.coverImage && book.coverImage.includes('/api/mediacover/') && !book.coverImage.includes('isbn=')) {
        const sep = book.coverImage.includes('?') ? '&' : '?'
        book.coverImage = `${book.coverImage}${sep}isbn=${encodeURIComponent(isbn)}`
      } else if (!book.coverImage) {
        book.coverImage = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(isbn)}-L.jpg?default=false`
      }
    }

    // Add request status to the book
    const bookWithStatus = {
      ...book,
      requestStatus: primaryState.requestStatus,
      requestId: primaryState.requestId,
      qualityProfileId: primaryState.qualityProfileId,
      availableFormat: primaryState.availableFormat,
      mimirrState: primaryState.mimirrState,
      instanceStates,
      canSendToKindle: Boolean(
        ebookState.mimirrState === 'Available' &&
          kindlePublic.enabled &&
          kindlePublic.configured
      ),
    }

    return NextResponse.json({ book: bookWithStatus })
  } catch (error) {
    if (error instanceof Error && error.message.includes('Authentication')) {
      return handleAuthError(error)
    }

    logger.error('Get book API error', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Failed to retrieve book' },
      { status: 500 }
    )
  }
}

export const GET = withLogging(getHandler)

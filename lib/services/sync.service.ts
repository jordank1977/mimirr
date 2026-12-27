import { db, requests, users, qualityProfileConfigs, bookCache, libraryBooks, syncJobs, type BookshelfInstance, type Request, type NewRequest } from '@/lib/db'
import { eq, and, sql, inArray, not, ne } from 'drizzle-orm'
import { logger } from '@/lib/utils/logger'
import { BookshelfService } from './bookshelf.service'
import { getConfiguredInstances, getInstanceConfig } from './bookshelf/instance-config'
import type { BookshelfConfig } from '@/types/bookshelf.types'
import { formatCoverImageUrl } from '@/lib/utils/format-cover-image'
import { KindleService } from './kindle.service'

let lastReconciliationTime: number = 0
const RECONCILIATION_INTERVAL_MS = 15 * 60 * 1000 // 15 minutes

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type BookshelfStatus = 'available' | 'unreleased' | 'processing'

/**
 * Map a Bookshelf book to Mimirr's library status.
 * Returns null when Bookshelf neither has files nor monitors the book (not wanted):
 * such books get no libraryBooks row and no System entry.
 */
function resolveBookshelfStatus(
  book: {
    statistics?: { bookFileCount?: number }
    hasFile?: boolean
    monitored?: boolean
    releaseDate?: string | null
  },
  now: Date = new Date()
): BookshelfStatus | null {
  const hasFiles = (book.statistics?.bookFileCount ?? 0) > 0 || book.hasFile === true
  if (hasFiles) return 'available'
  if (book.monitored !== true) return null
  const releaseDate = book.releaseDate ? new Date(book.releaseDate) : null
  return releaseDate && releaseDate > now ? 'unreleased' : 'processing'
}

export class SyncService {
  /**
   * Ensure a System user exists for ghost imports
   */
  private static async getSystemUserId(): Promise<number> {
    const SYSTEM_USERNAME = 'system_sync'

    // Check if system user exists
    const existing = await db
      .select()
      .from(users)
      .where(eq(users.username, SYSTEM_USERNAME))
      .limit(1)

    if (existing.length > 0) {
      return existing[0].id
    }

    // Create system user
    const newUser = await db.insert(users).values({
      username: SYSTEM_USERNAME,
      email: 'system@mimirr.local',
      passwordHash: 'SYSTEM_ACCOUNT_NO_LOGIN',
      role: 'admin',
      displayName: 'System',
    }).returning({ id: users.id })

    logger.info('Created system_sync user for ghost imports', { userId: newUser[0].id })
    return newUser[0].id
  }

  /**
   * Get fallback quality profile ID
   */
  private static async getFallbackQualityProfileId(instance: BookshelfInstance = 'ebook'): Promise<number> {
    const profiles = await db
      .select()
      .from(qualityProfileConfigs)
      .where(
        and(
          eq(qualityProfileConfigs.instance, instance),
          eq(qualityProfileConfigs.enabled, true)
        )
      )
      .limit(1)

    if (profiles.length > 0) {
      return profiles[0].profileId
    }

    // Absolute fallback
    return 1
  }

  /**
   * Main reconciliation engine (Baseline Sync)
   * Detached from standard polling. Triggered manually via API.
   * Implements the Hard Filter and Scorched Earth purge.
   */
  private static async normalizeLegacyStatuses(): Promise<void> {
    const statusMap: ReadonlyArray<readonly [string, Request['status']]> = [
      ['approved', 'processing'],
      ['Available', 'available'],
      ['Unreleased', 'unreleased'],
      ['Requested', 'pending'],
      ['Processing', 'processing'],
      ['Pending', 'pending'],
      ['Declined', 'declined'],
      ['Error', 'error']
    ]

    try {
      let totalUpdated = 0

      for (const [legacyStatus, newStatus] of statusMap) {
        const result = await db
          .update(requests)
          .set({ status: newStatus })
          .where(sql`${requests.status} = ${legacyStatus}`)

        totalUpdated += result.rowsAffected
      }

      if (totalUpdated > 0) {
        logger.info(`Normalized ${totalUpdated} legacy request statuses to strict lowercase`)
      }
    } catch (error) {
      logger.error('Failed to normalize legacy statuses:', error instanceof Error ? error.message : String(error))
    }
  }

  static async runBackgroundSync(targetInstance?: BookshelfInstance): Promise<void> {
    try {
      logger.info('Starting scheduled background polling sync...', { targetInstance: targetInstance ?? 'all' })

      // 1. Fetch configured instances
      const configuredInstances = await getConfiguredInstances()
      const instancesToSync = targetInstance
        ? configuredInstances.filter((cfg) => cfg.instance === targetInstance)
        : configuredInstances

      if (instancesToSync.length === 0) {
        logger.warn('Bookshelf configuration missing. Skipping background sync.', { targetInstance: targetInstance ?? 'all' })
        return
      }

      const { ReadarrJobOrchestrator } = await import('./orchestrator.service')

      for (const cfg of instancesToSync) {
        const bookshelfConfig = {
          url: cfg.url,
          apiKey: cfg.apiKey,
        }

        // 2. Concurrency Lock check per instance
        const activeJobs = await db
          .select()
          .from(syncJobs)
          .where(and(eq(syncJobs.instance, cfg.instance), eq(syncJobs.status, 'scanning')))
          .limit(1)

        if (activeJobs.length > 0) {
          const activeJob = activeJobs[0]
          const startedAt = new Date(activeJob.startedAt).getTime()
          const now = Date.now()

          // Fail-safe: Release lock if scanning for > 2 hours
          if (now - startedAt > 2 * 60 * 60 * 1000) {
            logger.warn(`Stale sync job detected (ID: ${activeJob.id}, instance: ${cfg.instance}). Clearing lock.`)
            await db.update(syncJobs)
              .set({
                status: 'error',
                currentLogMessage: 'Job timed out after 2 hours.',
                completedAt: new Date()
              })
              .where(eq(syncJobs.id, activeJob.id))
          } else {
            logger.info('A sync job is already running for instance. Skipping scheduled sync.', { instance: cfg.instance })
            continue
          }
        }

        // 3. Create new job
        const newJob = await db
          .insert(syncJobs)
          .values({
            instance: cfg.instance,
            status: 'scanning',
            currentLogMessage: `Initializing ${cfg.instance} background sync...`,
          })
          .returning()

        const jobId = newJob[0].id

        // 4. Run Orchestrator (Library Baseline Sync)
        await ReadarrJobOrchestrator.startJob(jobId, bookshelfConfig, cfg.instance)
      }

      // 5. Run Active Request Target Polling (Headless Sniper Poller)
      try {
        logger.info('Starting headless request target polling...')
        const { RequestService } = await import('./request.service')
        const pollResult = await RequestService.targetPollActiveRequests()
        logger.info('Headless request target polling completed', {
          checked: pollResult.checked,
          updated: pollResult.updated,
          errors: pollResult.errors
        })
      } catch (pollError) {
        logger.error('Error during headless request target polling', {
          error: pollError instanceof Error ? pollError.message : pollError
        })
      }

      // 6. Destination-confirmed reader alerts (Kindle, BookLore, Audiobookshelf)
      try {
        const { ReadyAlertService } = await import('./ready-alert.service')
        await ReadyAlertService.processReadyAlerts()
      } catch (readyError) {
        logger.error('Error during destination-ready alert sweep', {
          error: readyError instanceof Error ? readyError.message : readyError
        })
      }

    } catch (error) {
      logger.error('Error during scheduled background sync', { error: error instanceof Error ? error.message : error })
    }
  }

  static async reconcileWithReadarr(
    config: BookshelfConfig,
    jobId?: number,
    instance: BookshelfInstance = 'ebook'
  ): Promise<{ added: number, orphaned: number, purged: number }> {
    logger.info('Starting Baseline Sync & Active State Reconciliation with Readarr', { instance })

    await this.normalizeLegacyStatuses()
    let addedCount = 0;
    let orphanedCount = 0;
    let purgedCount = 0;

    try {
      const { ReadarrService } = await import('@/lib/services/readarr.service');

      let shouldTriggerBookLore = false

      // 0. Sync quality profiles first so stale audio profiles & dangling profile IDs are reconciled before matching requests
      try {
        await BookshelfService.syncQualityProfiles(config, instance)
      } catch (qpErr) {
        logger.warn('Failed to sync quality profiles at start of reconciliation', {
          instance,
          error: qpErr instanceof Error ? qpErr.message : qpErr,
        })
      }

      // 1. Fetch bulk library and authors from Readarr
      const readarrAuthors = await BookshelfService.getLibraryAuthors(config)
      const readarrLibrary = await ReadarrService.scanLocalLibrary(config)

      // Build author lookup map
      const authorMap = new Map<number, string>()
      for (const author of readarrAuthors) {
        if (author.id && author.authorName) {
          authorMap.set(author.id, author.authorName)
        }
      }

      // Build lookup maps for fast access
      const readarrBooksByBookshelfId = new Map<number, any>()
      const readarrBooksByForeignId = new Map<string, any>()
      const readarrForeignIds = new Set<string>()

      for (const book of readarrLibrary) {
        if (book.id) {
          readarrBooksByBookshelfId.set(book.id, book)
        }
        if (book.foreignBookId) {
          const fId = String(book.foreignBookId)
          readarrForeignIds.add(fId)
          const existing = readarrBooksByForeignId.get(fId)
          const hasFiles = book.statistics?.bookFileCount > 0 || book.hasFile === true
          if (!existing || hasFiles || book.monitored) {
            readarrBooksByForeignId.set(fId, book)
          }
        }
      }

      // Ensure system user exists
      const systemUserId = await this.getSystemUserId()

      // Prepare opposite-instance context for cross-instance request re-homing
      const otherInstance: BookshelfInstance = instance === 'ebook' ? 'audiobook' : 'ebook'
      const otherInstanceRequests = await db
        .select()
        .from(requests)
        .where(eq(requests.instance, otherInstance))

      let otherInstanceBooksCache: Map<string, any> | null = null
      const getOtherInstanceBooksByForeignId = async (): Promise<Map<string, any>> => {
        if (otherInstanceBooksCache) return otherInstanceBooksCache
        const map = new Map<string, any>()
        try {
          const otherCfg = await getInstanceConfig(otherInstance)
          if (otherCfg.configured) {
            const otherBooks = await BookshelfService.getLibraryBooks({
              url: otherCfg.url,
              apiKey: otherCfg.apiKey,
            })
            for (const b of otherBooks) {
              if (b.foreignBookId) {
                const fId = String(b.foreignBookId)
                const existing = map.get(fId)
                const hasFiles = b.statistics?.bookFileCount > 0 || b.hasFile === true
                if (!existing || hasFiles || b.monitored) {
                  map.set(fId, b)
                }
              }
            }
          }
        } catch (otherErr) {
          logger.warn('Failed to fetch opposite instance library for cross-instance reconciliation; falling back to local cache', {
            otherInstance,
            error: otherErr instanceof Error ? otherErr.message : otherErr,
          })
          const localOtherBooks = await db
            .select()
            .from(libraryBooks)
            .where(eq(libraryBooks.instance, otherInstance))
          for (const lb of localOtherBooks) {
            if (lb.foreignBookId) {
              map.set(String(lb.foreignBookId), lb)
            }
          }
        }
        otherInstanceBooksCache = map
        return map
      }

      // 2. Query Mimirr's requests table (only those tracking this Readarr instance)
      const mimirrRequests = await db
        .select()
        .from(requests)
        .where(eq(requests.instance, instance))

      const mimirrBookshelfIds = new Set<number>()
      const mimirrForeignIds = new Set<string>()

      const orphansToDelete: number[] = []
      const scorchForeignIds = new Set<string>()

      for (const req of mimirrRequests) {
        const reqForeignId = String(req.foreignBookId || req.bookId || '')
        let readarrBook = req.bookshelfId
          ? readarrBooksByBookshelfId.get(req.bookshelfId)
          : undefined

        // Guard against integer bookshelfId collisions across migrated/split instances
        if (
          readarrBook &&
          reqForeignId &&
          readarrBook.foreignBookId &&
          String(readarrBook.foreignBookId) !== reqForeignId
        ) {
          logger.warn('Detected bookshelfId collision on request; clearing stale bookshelfId match', {
            requestId: req.id,
            instance,
            bookshelfId: req.bookshelfId,
            expectedForeignId: reqForeignId,
            actualForeignId: readarrBook.foreignBookId,
          })
          readarrBook = undefined
        }

        // Fallback: re-link by foreignBookId on the same instance if bookshelfId changed or was missing
        let relinkedByForeignId = false
        if (!readarrBook && reqForeignId) {
          readarrBook = readarrBooksByForeignId.get(reqForeignId)
          if (readarrBook) {
            relinkedByForeignId = true
          }
        }

        if (readarrBook) {
          mimirrBookshelfIds.add(readarrBook.id)
          if (reqForeignId) {
            mimirrForeignIds.add(reqForeignId)
          }

          const hasFiles = readarrBook.statistics?.bookFileCount > 0 || readarrBook.hasFile === true
          const bookshelfStatus = resolveBookshelfStatus(readarrBook)
          const isSystemEntry = req.userId === systemUserId

          if (isSystemEntry && bookshelfStatus === null) {
            // Scorched Earth Purge: Bookshelf no longer monitors this file-less book.
            // Monitored file-less books keep their System entry (same rule as Ghost Import below).
            orphansToDelete.push(req.id)
            if (req.foreignBookId) scorchForeignIds.add(String(req.foreignBookId))
            if (req.bookId) scorchForeignIds.add(String(req.bookId))
            logger.info('Identified unmonitored file-less ghost request for scorched earth purge', {
              requestId: req.id,
              instance,
              bookshelfId: readarrBook.id,
              bookId: req.bookId,
            })
          } else {
            const updateFields: Partial<NewRequest> = {}
            if (relinkedByForeignId || req.bookshelfId !== readarrBook.id) {
              updateFields.bookshelfId = readarrBook.id
              req.bookshelfId = readarrBook.id
            }
            if (
              typeof readarrBook.qualityProfileId === 'number' &&
              readarrBook.qualityProfileId > 0 &&
              req.qualityProfileId !== readarrBook.qualityProfileId
            ) {
              updateFields.qualityProfileId = readarrBook.qualityProfileId
              req.qualityProfileId = readarrBook.qualityProfileId
            }
            // System entries skip the 2-minute request checker, so keep their status current here
            if (
              isSystemEntry &&
              bookshelfStatus &&
              bookshelfStatus !== 'available' &&
              req.status !== bookshelfStatus
            ) {
              updateFields.status = bookshelfStatus
            }
            if (isSystemEntry && req.notes?.startsWith('MIMIRR_SEARCHING')) {
              updateFields.notes = null
            }
            if (hasFiles && req.status !== 'available' && req.status !== 'Available') {
              updateFields.status = 'available'
              updateFields.completedAt = new Date()
              if (req.notes && req.notes.includes('MIMIRR_MANUAL_INTERVENTION_REQUIRED')) {
                updateFields.notes = ''
              }
              shouldTriggerBookLore = true
            }

            if (Object.keys(updateFields).length > 0) {
              try {
                await db
                  .update(requests)
                  .set(updateFields)
                  .where(eq(requests.id, req.id))
                logger.info('Reconciled request fields from Readarr library', {
                  requestId: req.id,
                  instance,
                  updatedFields: Object.keys(updateFields),
                })
              } catch (e) {
                logger.error('Failed to update reconciled request fields', { error: e, requestId: req.id })
              }
            }
          }
        } else if (req.bookshelfId) {
          // Book is gone from this instance — check if it moved to the opposite Readarr instance before purging
          const otherBooksMap = await getOtherInstanceBooksByForeignId()
          const bookOnOther = reqForeignId ? otherBooksMap.get(reqForeignId) : undefined

          if (bookOnOther) {
            const existingOnOther = otherInstanceRequests.find(
              (r) => String(r.foreignBookId || r.bookId) === reqForeignId
            )
            const otherBookshelfId: number | null =
              typeof bookOnOther.bookshelfId === 'number'
                ? bookOnOther.bookshelfId
                : (typeof bookOnOther.id === 'number' ? bookOnOther.id : null)
            const otherProfileId =
              typeof bookOnOther.qualityProfileId === 'number' && bookOnOther.qualityProfileId > 0
                ? bookOnOther.qualityProfileId
                : req.qualityProfileId

            if (!existingOnOther) {
              const audiobookKindleReset =
                otherInstance === 'audiobook'
                  ? {
                      sendToKindle: false,
                      kindleDeliveryStatus: 'none' as const,
                      kindleError: null,
                    }
                  : {}
              await db
                .update(requests)
                .set({
                  instance: otherInstance,
                  bookshelfId: otherBookshelfId,
                  qualityProfileId: otherProfileId,
                  ...audiobookKindleReset,
                })
                .where(eq(requests.id, req.id))
              otherInstanceRequests.push({
                ...req,
                instance: otherInstance,
                bookshelfId: otherBookshelfId,
                qualityProfileId: otherProfileId,
                ...audiobookKindleReset,
              })
              logger.info('Re-homed request to opposite Bookshelf instance instead of hard-purging', {
                requestId: req.id,
                fromInstance: instance,
                toInstance: otherInstance,
                foreignBookId: reqForeignId,
                newBookshelfId: otherBookshelfId,
              })
            } else if (existingOnOther.userId === systemUserId && req.userId !== systemUserId) {
              // Replace system_sync ghost on opposite instance with the real user's request
              await db.delete(requests).where(eq(requests.id, existingOnOther.id))
              const resolvedBookshelfId = otherBookshelfId ?? existingOnOther.bookshelfId
              const audiobookKindleReset =
                otherInstance === 'audiobook'
                  ? {
                      sendToKindle: false,
                      kindleDeliveryStatus: 'none' as const,
                      kindleError: null,
                    }
                  : {}
              await db
                .update(requests)
                .set({
                  instance: otherInstance,
                  bookshelfId: resolvedBookshelfId,
                  qualityProfileId: otherProfileId,
                  ...audiobookKindleReset,
                })
                .where(eq(requests.id, req.id))
              const idx = otherInstanceRequests.findIndex((r) => r.id === existingOnOther.id)
              if (idx !== -1) {
                otherInstanceRequests[idx] = {
                  ...req,
                  instance: otherInstance,
                  bookshelfId: resolvedBookshelfId,
                  qualityProfileId: otherProfileId,
                  ...audiobookKindleReset,
                }
              }
              logger.info('Replaced system_sync ghost on opposite instance with user request', {
                requestId: req.id,
                replacedGhostId: existingOnOther.id,
                fromInstance: instance,
                toInstance: otherInstance,
                foreignBookId: reqForeignId,
              })
            } else if (req.userId !== systemUserId && existingOnOther.userId !== req.userId) {
              const audiobookKindleReset =
                otherInstance === 'audiobook'
                  ? {
                      sendToKindle: false,
                      kindleDeliveryStatus: 'none' as const,
                      kindleError: null,
                    }
                  : {}
              await db
                .update(requests)
                .set({
                  instance: otherInstance,
                  bookshelfId: otherBookshelfId,
                  qualityProfileId: otherProfileId,
                  ...audiobookKindleReset,
                })
                .where(eq(requests.id, req.id))
              logger.info('Re-homed additional user request to opposite Bookshelf instance', {
                requestId: req.id,
                fromInstance: instance,
                toInstance: otherInstance,
                foreignBookId: reqForeignId,
              })
            } else {
              orphansToDelete.push(req.id)
              logger.info('Identified duplicate/ghost request superseded on opposite instance for purge', {
                requestId: req.id,
                instance,
                otherInstance,
                foreignBookId: reqForeignId,
              })
            }
          } else {
            // Book is completely gone from both Readarr instances
            orphansToDelete.push(req.id)
            logger.info('Identified orphaned request for hard purge', {
              requestId: req.id,
              instance,
              bookshelfId: req.bookshelfId,
              bookId: req.bookId,
            })
          }
        }

        if (req.foreignBookId) {
          mimirrForeignIds.add(String(req.foreignBookId))
        } else if (req.bookId) {
          mimirrForeignIds.add(String(req.bookId))
        }
      }

      // Execute Hard Purge and Scorched Earth Purge (requests)
      if (orphansToDelete.length > 0) {
         // Batch delete in chunks if necessary, SQLite has limits but usually ok for small arrays
         await db.delete(requests).where(inArray(requests.id, orphansToDelete))
         orphanedCount = orphansToDelete.length;
         logger.info(`Completed Hard Purge: Deleted ${orphansToDelete.length} orphaned/file-less requests.`)
      }

      // Execute Scorched Earth Purge (metadata caches)
      if (scorchForeignIds.size > 0) {
        // Find which of these foreignIds are STILL being requested by REAL users (across all instances)
        const remainingRequests = await db
          .select({ bookId: requests.bookId, foreignBookId: requests.foreignBookId })
          .from(requests)
          .where(not(eq(requests.userId, systemUserId)))

        const otherInstanceLibraryBooks = await db
          .select({ foreignBookId: libraryBooks.foreignBookId })
          .from(libraryBooks)
          .where(ne(libraryBooks.instance, instance))

        const activeForeignIds = new Set<string>()
        for (const req of remainingRequests) {
          if (req.foreignBookId) activeForeignIds.add(String(req.foreignBookId))
          if (req.bookId) activeForeignIds.add(String(req.bookId))
        }
        for (const lb of otherInstanceLibraryBooks) {
          if (lb.foreignBookId) activeForeignIds.add(String(lb.foreignBookId))
        }

        // Filter out IDs that are still actively requested or owned in another instance
        const cacheIdsToPurge = Array.from(scorchForeignIds).filter(id => !activeForeignIds.has(id))

        if (cacheIdsToPurge.length > 0) {
          // Purge from bookCache
          await db.delete(bookCache).where(inArray(bookCache.id, cacheIdsToPurge))

          // Purge from libraryBooks for this instance
          await db.delete(libraryBooks).where(
            and(
              eq(libraryBooks.instance, instance),
              inArray(libraryBooks.foreignBookId, cacheIdsToPurge)
            )
          )
          purgedCount = cacheIdsToPurge.length;

          logger.info(`Completed Scorched Earth Cache Purge: Deleted metadata for ${cacheIdsToPurge.length} file-less ghost books.`, { instance })
        }
      }

      // 3.5 Populate libraryBooks table
      const uniqueLibraryBooks = new Map<string, any>()
      for (const book of readarrLibrary) {
        const foreignBookId = String(book.foreignBookId || book.id)
        const status = resolveBookshelfStatus(book)

        // Skip unmonitored books without files
        if (!status) {
          continue;
        }

        const existing = uniqueLibraryBooks.get(foreignBookId)
        // Deduplicate: Prioritize the duplicate that has files ('available')
        if (!existing || status === 'available') {
           uniqueLibraryBooks.set(foreignBookId, {
              instance,
              foreignBookId,
              status,
              bookshelfId: book.id,
              title: book.title || '',
              authorName: authorMap.get(book.authorId) || '',
           })
        }
      }

      // Purge deleted books from libraryBooks that no longer exist in this Bookshelf instance
      const existingLibBooks = await db
        .select({ foreignBookId: libraryBooks.foreignBookId })
        .from(libraryBooks)
        .where(eq(libraryBooks.instance, instance))

      const staleLibIds = existingLibBooks
        .filter(b => !uniqueLibraryBooks.has(b.foreignBookId))
        .map(b => b.foreignBookId)

      if (staleLibIds.length > 0) {
        const chunkSize = 100
        for (let i = 0; i < staleLibIds.length; i += chunkSize) {
          const chunk = staleLibIds.slice(i, i + chunkSize)
          await db.delete(libraryBooks).where(
            and(
              eq(libraryBooks.instance, instance),
              inArray(libraryBooks.foreignBookId, chunk)
            )
          )
        }
        logger.info(`Completed LibraryBooks Pruning: Removed ${staleLibIds.length} deleted books from libraryBooks cache.`, { instance })
      }

      const libraryBooksToUpsert = Array.from(uniqueLibraryBooks.values())
      if (libraryBooksToUpsert.length > 0) {
        try {
          // Batch upsert library books
          const chunkSize = 100
          for (let i = 0; i < libraryBooksToUpsert.length; i += chunkSize) {
            const chunk = libraryBooksToUpsert.slice(i, i + chunkSize)
            await db.insert(libraryBooks).values(chunk).onConflictDoUpdate({
              target: [libraryBooks.instance, libraryBooks.foreignBookId],
              set: {
                status: sql`excluded.status`,
                bookshelfId: sql`excluded.bookshelf_id`,
                title: sql`excluded.title`,
                authorName: sql`excluded.author_name`
              }
            })
          }
          logger.info(`Completed LibraryBooks Upsert: Synced ${libraryBooksToUpsert.length} books.`, { instance })
        } catch (e) {
          logger.error('Failed to upsert libraryBooks during Baseline Sync', { instance, error: e })
        }
      }

      // 3.6 Cache unmonitored catalog books for Discover shelves
      try {
        let loggedSampleFields = false
        const catalogBooksMap = new Map<string, {
          id: string
          title: string
          author: string | null
          coverImage: string | null
          description: string | null
          publishedDate: string | null
          pageCount: number | null
          genres: string | null
          rating: string | null
        }>()

        for (const book of readarrLibrary) {
          if (resolveBookshelfStatus(book) !== null) {
            continue
          }

          if (!loggedSampleFields && book && typeof book === 'object') {
            logger.debug('Catalog book bulk payload sample fields', {
              instance,
              fields: Object.keys(book).sort(),
            })
            loggedSampleFields = true
          }

          const foreignBookId = String(book.foreignBookId || book.id || '').trim()
          const titleStr = typeof book.title === 'string' ? book.title.trim() : ''
          if (!foreignBookId || !titleStr || uniqueLibraryBooks.has(foreignBookId)) {
            continue
          }

          const images: Array<{ remoteUrl?: string | null; url?: string | null }> =
            Array.isArray(book.images) ? book.images : []
          const validRemote = images.find(
            (img) => img?.remoteUrl && img.remoteUrl !== 'null' && img.remoteUrl.startsWith('http')
          )?.remoteUrl
          const localUrl = images.find(
            (img) => img?.url && img.url !== 'null' && img.url !== 'undefined'
          )?.url
          const resolvedCover = validRemote || (localUrl ? formatCoverImageUrl(localUrl) : null) || null

          catalogBooksMap.set(foreignBookId, {
            id: foreignBookId,
            title: titleStr,
            author: authorMap.get(book.authorId) || null,
            coverImage: resolvedCover,
            description: typeof book.overview === 'string' && book.overview.trim() ? book.overview : null,
            publishedDate: book.releaseDate ? String(book.releaseDate) : null,
            pageCount: typeof book.pageCount === 'number' && book.pageCount > 0 ? book.pageCount : null,
            genres: Array.isArray(book.genres) ? JSON.stringify(book.genres) : null,
            rating: book.ratings?.value ? String(book.ratings.value) : null,
          })
        }

        const catalogBooksToUpsert = Array.from(catalogBooksMap.values())
        const chunkSize = 100
        for (let i = 0; i < catalogBooksToUpsert.length; i += chunkSize) {
          const chunk = catalogBooksToUpsert.slice(i, i + chunkSize)
          await db.insert(bookCache).values(chunk).onConflictDoUpdate({
            target: bookCache.id,
            set: {
              title: sql`excluded.title`,
              author: sql`COALESCE(excluded.author, ${bookCache.author})`,
              coverImage: sql`CASE WHEN excluded.cover_image LIKE 'http%' THEN excluded.cover_image ELSE COALESCE(${bookCache.coverImage}, excluded.cover_image) END`,
              description: sql`COALESCE(excluded.description, ${bookCache.description})`,
              publishedDate: sql`COALESCE(excluded.published_date, ${bookCache.publishedDate})`,
              pageCount: sql`COALESCE(excluded.page_count, ${bookCache.pageCount})`,
              genres: sql`COALESCE(excluded.genres, ${bookCache.genres})`,
              rating: sql`COALESCE(excluded.rating, ${bookCache.rating})`,
              cachedAt: new Date(),
            },
          })
        }
        logger.info(`Cached ${catalogBooksToUpsert.length} catalog books`, { instance })
      } catch (e) {
        logger.error('Failed to cache unmonitored catalog books during Baseline Sync', { instance, error: e })
      }

      // 4. Diff: Ghost Import & Deep-Sync
      const ghostsToImport = []
      const fallbackQualityProfileId = await this.getFallbackQualityProfileId(instance)

      const activityLog: string[] = []
      const logToActivity = async (msg: string) => {
        activityLog.push(msg)
        if (jobId) {
          try {
            await db.update(syncJobs)
              .set({ activityLog: JSON.stringify(activityLog) })
              .where(eq(syncJobs.id, jobId))
          } catch(e) {}
        }
      }

      for (const book of readarrLibrary) {
        const foreignId = String(book.foreignBookId || book.id)

        // "Relevant Only" Filter: skip unmonitored books without files
        const ghostStatus = resolveBookshelfStatus(book)
        if (!ghostStatus) {
          continue;
        }

        const titleStr = book.title;
        const authorStr = authorMap.get(book.authorId);

        if (!authorStr || !titleStr) {
          logger.warn('Skipping book due to missing discrete author or title in Readarr payload. Pending Manual Review.', {
            id: book.id,
            foreignBookId: book.foreignBookId,
            authorId: book.authorId,
            title: titleStr
          });
          continue;
        }

        // Deep-Sync Fetch
        await delay(50); // 50ms breather

        const deepBook = await BookshelfService.getBook(config, book.id);
        const editions = await BookshelfService.getBookEditions(config, book.id);
        const firstEdition = editions && editions.length > 0 ? editions[0] : null;

        if (!firstEdition) {
          const warnMsg = `[Partial Import] Missing edition for: ${titleStr}`;
          logger.warn(warnMsg);
          await logToActivity(warnMsg);
        }

        const description = firstEdition?.overview || deepBook?.overview || book.overview;
        if (!description) {
          const warnMsg = `[Partial Import] Missing description for: ${titleStr}`;
          logger.warn(warnMsg);
          await logToActivity(warnMsg);
        }

        const allImages = [
          ...(firstEdition?.images || []),
          ...(book.images || [])
        ];
        const validRemote = allImages.find((img: any) =>
          img?.remoteUrl && img.remoteUrl !== 'null' && img.remoteUrl.startsWith('http')
        )?.remoteUrl;
        const localUrl = allImages.find((img: any) =>
          img?.url && img.url !== 'null' && img.url !== 'undefined'
        )?.url;
        const resolvedCover = validRemote || (localUrl ? formatCoverImageUrl(localUrl) : null);

        // Mapping Deep-Sync data
        const deepSyncData = {
          id: foreignId,
          title: titleStr,
          author: authorStr,
          rating: deepBook?.ratings?.value ? String(deepBook.ratings.value) : null,
          pageCount: book.pageCount || null,
          publishedDate: book.releaseDate ? String(book.releaseDate) : null,
          publisher: firstEdition?.publisher || null,
          isbn13: firstEdition?.isbn13 || null,
          description: description || null,
          genres: deepBook?.genres ? JSON.stringify(deepBook.genres) : null,
          coverImage: resolvedCover,
        }

        // Insert into cache
        try {
          await db.insert(bookCache).values(deepSyncData).onConflictDoUpdate({
             target: bookCache.id,
             set: deepSyncData
          })
        } catch (e) {
           logger.warn('Failed to insert/update deep-sync cache entry', { foreignId, error: e })
        }

        // Check for Legacy Requests (Backfill Migration)
        const legacyRequest = mimirrRequests.find(req =>
          (req.foreignBookId === foreignId || req.bookId === foreignId) && !req.bookshelfId
        );

        if (legacyRequest) {
          // Backfill: Update the legacy request with the missing bookshelfId
          try {
            const updateFields: Partial<NewRequest> = {
              bookshelfId: book.id,
              foreignBookId: foreignId,
              qualityProfileId: book.qualityProfileId || legacyRequest.qualityProfileId,
              status: ghostStatus
            }
            if (legacyRequest.notes && legacyRequest.notes.includes('MIMIRR_MANUAL_INTERVENTION_REQUIRED')) {
              updateFields.notes = ''
            }
            await db.update(requests)
              .set(updateFields)
              .where(eq(requests.id, legacyRequest.id));

            logger.info('Backfilled legacy request with Readarr bookshelfId', {
              requestId: legacyRequest.id,
              instance,
              bookshelfId: book.id,
              foreignBookId: foreignId
            });
            mimirrBookshelfIds.add(book.id); // Add it to avoid processing as ghost below if logic shifts
          } catch (e) {
            logger.warn('Failed to backfill legacy request', { requestId: legacyRequest.id, error: e });
          }
        } else if (!mimirrForeignIds.has(foreignId) && !mimirrBookshelfIds.has(book.id)) {
          // Check if an existing request on the opposite instance belongs to this book (moved during bifurcation)
          const matchingOtherRequests = otherInstanceRequests.filter(
            (r) => String(r.foreignBookId || r.bookId) === foreignId
          )
          const candidateFromOther =
            matchingOtherRequests.find((r) => r.userId !== systemUserId) ||
            matchingOtherRequests[0]

          if (candidateFromOther) {
            const otherBooksMap = await getOtherInstanceBooksByForeignId()
            if (!otherBooksMap.has(foreignId)) {
              try {
                const claimFields: Partial<NewRequest> = {
                  instance,
                  bookshelfId: book.id,
                  foreignBookId: foreignId,
                  qualityProfileId: book.qualityProfileId || fallbackQualityProfileId,
                  status: ghostStatus,
                  ...(instance === 'audiobook'
                    ? {
                        sendToKindle: false,
                        kindleDeliveryStatus: 'none' as const,
                        kindleError: null,
                      }
                    : {}),
                }
                if (candidateFromOther.notes && candidateFromOther.notes.includes('MIMIRR_MANUAL_INTERVENTION_REQUIRED')) {
                  claimFields.notes = ''
                }
                await db
                  .update(requests)
                  .set(claimFields)
                  .where(eq(requests.id, candidateFromOther.id))

                mimirrForeignIds.add(foreignId)
                mimirrBookshelfIds.add(book.id)
                const otherIdx = otherInstanceRequests.findIndex((r) => r.id === candidateFromOther.id)
                if (otherIdx !== -1) otherInstanceRequests.splice(otherIdx, 1)

                logger.info('Claimed and re-homed existing request from opposite instance during sync', {
                  requestId: candidateFromOther.id,
                  fromInstance: otherInstance,
                  toInstance: instance,
                  bookshelfId: book.id,
                  foreignBookId: foreignId,
                })
                if (ghostStatus === 'available') {
                  shouldTriggerBookLore = true
                }
                continue
              } catch (claimErr) {
                logger.warn('Failed to claim existing request from opposite instance', {
                  requestId: candidateFromOther.id,
                  error: claimErr,
                })
              }
            }
          }

          // If it's not in Mimirr's tracking set AND not a legacy request
          const addedDate = book.added ? new Date(book.added) : new Date()

          const ghostRequest: NewRequest = {
            userId: systemUserId,
            instance,
            bookId: foreignId, // Use foreignBookId as primary Mimirr ID for ghost imports
            status: ghostStatus, // Reflect actual status
            qualityProfileId: book.qualityProfileId || fallbackQualityProfileId,
            bookshelfId: book.id,
            requestedAt: addedDate,
            processedAt: addedDate,
            completedAt: addedDate,
            foreignBookId: foreignId,
            foreignAuthorId: String(book.authorId || ''),
            notes: null, // Start clean, no notes unless needed
            sendToKindle: false,
            kindleDeliveryStatus: 'none',
          }

          ghostsToImport.push(ghostRequest)
        }
      }

      // Execute Ghost Import
      if (ghostsToImport.length > 0) {
         // Break into chunks if necessary
         const chunkSize = 50
         for (let i = 0; i < ghostsToImport.length; i += chunkSize) {
            const chunk = ghostsToImport.slice(i, i + chunkSize)
            await db.insert(requests).values(chunk)
         }
         addedCount = ghostsToImport.length;
         logger.info(`Completed Ghost Import: Added ${ghostsToImport.length} synthetic requests.`)
         
         // If any ghosts were added and are available, we should trigger BookLore scan
         if (ghostsToImport.some(g => g.status === 'available' || g.status === 'Available')) {
           shouldTriggerBookLore = true
         }
      }

      // Hybrid Fallback: Trigger BookLore or Audiobookshelf scan if any books transitioned to 'available'
      if (shouldTriggerBookLore) {
        if (instance === 'ebook') {
          import('@/lib/services/booklore.service').then(({ BookLoreService }) => {
            BookLoreService.getConfig().then(bookLoreConfig => {
              if (bookLoreConfig) {
                logger.info('Triggering automated BookLore scan from background sync (hybrid fallback)');
                BookLoreService.refreshLibrary(bookLoreConfig).catch(err => {
                  logger.error('Automated BookLore scan failed during background sync', { error: err });
                });
              }
            }).catch(err => {
              logger.error('Failed to retrieve BookLore config for automated scan during background sync', { error: err });
            });
          });
        } else {
          import('@/lib/services/audiobookshelf.service').then(({ AudiobookshelfService }) => {
            AudiobookshelfService.getConfig().then(absConfig => {
              if (absConfig.configured) {
                logger.info('Triggering automated Audiobookshelf scan from background sync (hybrid fallback)');
                AudiobookshelfService.triggerScan(absConfig).catch(err => {
                  logger.error('Automated Audiobookshelf scan failed during background sync', { error: err });
                });
              }
            }).catch(err => {
              logger.error('Failed to retrieve Audiobookshelf config for automated scan during background sync', { error: err });
            });
          });
        }
      }

      if (instance === 'ebook') {
        KindleService.processPendingDeliveries().catch((err) => {
          logger.error('Automated Kindle delivery sweep failed during background sync', {
            error: err instanceof Error ? err.message : err,
          })
        })
      }

      logger.info('Baseline Sync & Active State Reconciliation complete')
      return { added: addedCount, orphaned: orphanedCount, purged: purgedCount };

    } catch (error) {
      logger.error('Failed to execute Active State Reconciliation', { error: error instanceof Error ? error.message : error })
      throw error; // Rethrow so the API endpoint catches it
    }
  }
}

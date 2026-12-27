import { and, eq, inArray, isNull } from 'drizzle-orm'
import { bookCache, db, libraryBooks, requests, users } from '@/lib/db'
import type { NotificationType, ReadyDestination, Request } from '@/lib/db/schema'
import { logger } from '@/lib/utils/logger'
import { bookMatches } from '@/lib/utils/title-match'
import { AudiobookshelfService } from './audiobookshelf.service'
import { BookLoreService } from './booklore.service'
import { getKindleConfig } from './kindle/kindle-config'
import { NotificationService, type UserNotificationRules } from './notification.service'

/**
 * Destination-confirmed reader alerts.
 *
 * A reader hears about a request exactly once, and only after the title is
 * confirmed on its final destination:
 *   - eBook with Send to Kindle  -> Kindle SMTP delivery accepted
 *   - eBook without Kindle       -> title indexed in BookLore
 *   - Audiobook                  -> title indexed in Audiobookshelf
 * When BookLore / Audiobookshelf is not configured, Bookshelf's on-disk file
 * check (status 'available') is the confirmation instead.
 */

const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000
const UNVERIFIED_AFTER_MS = 6 * 60 * 60 * 1000
const SCAN_DEBOUNCE_MS = 10 * 60 * 1000

const globalForReady = globalThis as unknown as {
  __mimirrReadySweepRunning?: boolean
  __mimirrBookLoreScanAt?: number
  __mimirrAbsScanAt?: number
}

interface Candidate {
  request: Request
  title: string
  author: string
  readyAt: Date
}

interface SweepResult {
  notified: number
  unverified: number
  waiting: number
}

async function resolveTitle(request: Request): Promise<{ title: string; author: string }> {
  const ids = Array.from(
    new Set([request.foreignBookId, request.bookId].filter((v): v is string => Boolean(v && v.trim())))
  )
  if (ids.length === 0) return { title: 'Your book', author: '' }

  const lib = await db
    .select({ title: libraryBooks.title, authorName: libraryBooks.authorName })
    .from(libraryBooks)
    .where(and(eq(libraryBooks.instance, request.instance), inArray(libraryBooks.foreignBookId, ids)))
    .limit(1)
  if (lib[0]?.title) return { title: lib[0].title, author: lib[0].authorName || '' }

  const cache = await db
    .select({ title: bookCache.title, author: bookCache.author })
    .from(bookCache)
    .where(inArray(bookCache.id, ids))
    .limit(1)
  if (cache[0]?.title && cache[0].title !== 'Unknown Book') {
    return { title: cache[0].title, author: cache[0].author || '' }
  }
  return { title: 'Your book', author: '' }
}

/**
 * Atomically claim a request for notification so overlapping sweeps never double-send.
 */
async function claim(requestId: number, destination: ReadyDestination): Promise<boolean> {
  const claimed = await db
    .update(requests)
    .set({ notifiedAvailableAt: new Date(), readyDestination: destination })
    .where(and(eq(requests.id, requestId), isNull(requests.notifiedAvailableAt)))
    .returning({ id: requests.id })
  return claimed.length > 0
}

const READY_COPY: Record<
  'kindle' | 'booklore' | 'audiobookshelf' | 'library',
  { type: NotificationType; title: string; message: (title: string, instance: string) => string }
> = {
  kindle: {
    type: 'kindle_ready',
    title: 'Ready on your Kindle',
    message: (t) => `${t} is ready on your Kindle.`,
  },
  booklore: {
    type: 'booklore_ready',
    title: 'Ready on BookLore',
    message: (t) => `${t} is ready on BookLore.`,
  },
  audiobookshelf: {
    type: 'audiobookshelf_ready',
    title: 'Ready on Audiobookshelf',
    message: (t) => `${t} is ready on Audiobookshelf.`,
  },
  library: {
    type: 'library_ready',
    title: 'Ready in your library',
    message: (t, instance) =>
      instance === 'audiobook' ? `${t} is ready to listen to.` : `${t} is ready to read.`,
  },
}

async function notifyReader(
  candidate: Candidate,
  destination: 'kindle' | 'booklore' | 'audiobookshelf' | 'library',
  externalLink?: { url: string; label: string }
): Promise<boolean> {
  if (!(await claim(candidate.request.id, destination))) return false
  const copy = READY_COPY[destination]
  await NotificationService.deliverToUser(candidate.request.userId, {
    type: copy.type,
    title: copy.title,
    message: copy.message(candidate.title, candidate.request.instance),
    instance: candidate.request.instance,
    link: '/requests',
    tag: `request-${candidate.request.id}`,
    externalLink,
  })
  return true
}

async function markUnverified(candidate: Candidate, serverName: string): Promise<void> {
  if (!(await claim(candidate.request.id, 'unverified'))) return
  const adminIds = await NotificationService.getAdminUserIds()
  for (const adminId of adminIds) {
    await NotificationService.deliverToUser(adminId, {
      type: 'destination_unverified',
      title: `Not found in ${serverName}`,
      message: `${candidate.title} downloaded, but Mimirr could not find it in ${serverName} after 6 hours. The reader was not alerted.`,
      link: '/requests/all',
      tag: `request-${candidate.request.id}`,
    })
  }
  logger.warn('Destination confirmation timed out; reader not alerted', {
    requestId: candidate.request.id,
    destination: serverName,
  })
}

export class ReadyAlertService {
  static async processReadyAlerts(): Promise<SweepResult> {
    const result: SweepResult = { notified: 0, unverified: 0, waiting: 0 }
    if (globalForReady.__mimirrReadySweepRunning) return result
    globalForReady.__mimirrReadySweepRunning = true

    try {
      const rows = await db
        .select({ request: requests, username: users.username })
        .from(requests)
        .innerJoin(users, eq(requests.userId, users.id))
        .where(
          and(
            inArray(requests.status, ['available', 'Available']),
            isNull(requests.notifiedAvailableAt)
          )
        )

      const pending = rows.filter((r) => r.username !== 'system_sync')
      if (pending.length === 0) return result

      const now = Date.now()
      const kindleConfig = await getKindleConfig()
      const kindleActive = kindleConfig.enabled && kindleConfig.configured

      const bookLoreQueue: Candidate[] = []
      const absQueue: Candidate[] = []

      for (const { request } of pending) {
        const readyAt = request.completedAt ?? request.processedAt ?? request.requestedAt
        if (now - readyAt.getTime() > LOOKBACK_MS) {
          await claim(request.id, 'expired')
          continue
        }

        const { title, author } = await resolveTitle(request)
        const candidate: Candidate = { request, title, author, readyAt }

        if (request.instance === 'ebook' && request.sendToKindle && kindleActive) {
          if (request.kindleDeliveryStatus === 'sent') {
            if (await notifyReader(candidate, 'kindle')) result.notified++
          } else if (request.kindleDeliveryStatus !== 'failed') {
            // Pending/processing deliveries wait; permanent failures go to reader + admins via KindleService
            result.waiting++
          }
          continue
        }

        if (request.instance === 'audiobook') absQueue.push(candidate)
        else bookLoreQueue.push(candidate)
      }

      if (bookLoreQueue.length > 0) {
        await this.verifyBookLore(bookLoreQueue, now, result)
      }
      if (absQueue.length > 0) {
        await this.verifyAudiobookshelf(absQueue, now, result)
      }

      if (result.notified > 0 || result.unverified > 0) {
        logger.info('Destination-ready alert sweep complete', { ...result })
      }
      return result
    } catch (error) {
      logger.error('Destination-ready alert sweep failed', {
        error: error instanceof Error ? error.message : String(error),
      })
      return result
    } finally {
      globalForReady.__mimirrReadySweepRunning = false
    }
  }

  private static async verifyBookLore(queue: Candidate[], now: number, result: SweepResult): Promise<void> {
    const config = await BookLoreService.getConfig()
    if (!config) {
      for (const candidate of queue) {
        if (await notifyReader(candidate, 'library')) result.notified++
      }
      return
    }

    const lastScan = globalForReady.__mimirrBookLoreScanAt ?? 0
    if (now - lastScan > SCAN_DEBOUNCE_MS) {
      globalForReady.__mimirrBookLoreScanAt = now
      await BookLoreService.refreshLibrary(config).catch(() => undefined)
    }

    const books = await BookLoreService.listLibraryBooks(config)
    for (const candidate of queue) {
      const found = books?.some((b) => bookMatches(candidate, b)) ?? false
      if (found) {
        if (await notifyReader(candidate, 'booklore')) result.notified++
      } else if (now - candidate.readyAt.getTime() > UNVERIFIED_AFTER_MS) {
        await markUnverified(candidate, 'BookLore')
        result.unverified++
      } else {
        result.waiting++
      }
    }
  }

  private static async verifyAudiobookshelf(queue: Candidate[], now: number, result: SweepResult): Promise<void> {
    const config = await AudiobookshelfService.getConfig()
    if (!config.configured) {
      for (const candidate of queue) {
        if (await notifyReader(candidate, 'library')) result.notified++
      }
      return
    }

    const lastScan = globalForReady.__mimirrAbsScanAt ?? 0
    if (now - lastScan > SCAN_DEBOUNCE_MS) {
      globalForReady.__mimirrAbsScanAt = now
      await AudiobookshelfService.triggerScan(config)
    }

    const distinctUserIds = Array.from(new Set(queue.map((c) => c.request.userId)))
    const rulesEntries = await Promise.all(
      distinctUserIds.map(async (uid) => [uid, await NotificationService.getUserRules(uid)] as const)
    )
    const rulesByUser = new Map<number, UserNotificationRules>(rulesEntries)

    for (const candidate of queue) {
      const userRules = rulesByUser.get(candidate.request.userId)
      if (userRules && !userRules.confirmAudiobookshelf) {
        if (await notifyReader(candidate, 'library')) result.notified++
        continue
      }

      let match: Awaited<ReturnType<typeof AudiobookshelfService.findAudiobook>> = null
      try {
        match = await AudiobookshelfService.findAudiobook(config, candidate)
      } catch (error) {
        logger.warn('Audiobookshelf search failed during destination check', {
          requestId: candidate.request.id,
          error: error instanceof Error ? error.message : String(error),
        })
      }

      if (match) {
        const externalLink = config.publicUrl
          ? { url: `${config.publicUrl}/item/${encodeURIComponent(match.libraryItemId)}`, label: 'Open in Audiobookshelf' }
          : undefined
        if (await notifyReader(candidate, 'audiobookshelf', externalLink)) result.notified++
      } else if (now - candidate.readyAt.getTime() > UNVERIFIED_AFTER_MS) {
        await markUnverified(candidate, 'Audiobookshelf')
        result.unverified++
      } else {
        result.waiting++
      }
    }
  }
}

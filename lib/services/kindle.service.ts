import fs from 'fs'
import os from 'os'
import path from 'path'
import { and, desc, eq, inArray, or } from 'drizzle-orm'
import { nanoid } from 'nanoid'
import { bookCache, db, libraryBooks, requests, users } from '@/lib/db'
import { logger } from '@/lib/utils/logger'
import { KINDLE_EMAIL_REGEX, type KindleSettingsInput } from '@/lib/utils/validation'
import { BookshelfService } from './bookshelf.service'
import { getInstanceConfig } from './bookshelf/instance-config'
import { buildSmtpTransport, enqueuePacedSmtpTask } from './smtp-queue'
import {
  buildCompliantEpubBuffer,
  KindlePipelineError,
} from './kindle/epub-preflight'
import {
  prepareKindleDeliverable,
  type PreparedKindleArtifact,
} from './kindle/format-converter'
import {
  detectSupportedEbookExtension,
  getKindleConfig,
  resolveJailedLocalBookPath,
  selectBestBookFile,
  type KindleConfig,
} from './kindle/kindle-config'

const COOLDOWN_MS = 60_000
const MAX_DELIVERY_ATTEMPTS = 3
const COVER_FETCH_TIMEOUT_MS = 8_000
const MAX_COVER_DOWNLOAD_BYTES = 15 * 1024 * 1024

interface KindleCooldownEntry {
  inFlight: boolean
  expiresAt: number
}

const globalForKindle = globalThis as unknown as {
  __mimirrKindleCooldowns?: Map<string, KindleCooldownEntry>
  __mimirrKindleSweepRunning?: boolean
}

function getCooldownMap(): Map<string, KindleCooldownEntry> {
  if (!globalForKindle.__mimirrKindleCooldowns) {
    globalForKindle.__mimirrKindleCooldowns = new Map<string, KindleCooldownEntry>()
  }
  return globalForKindle.__mimirrKindleCooldowns
}

function acquireCooldownLock(userId: number, keySuffix: string): string {
  const map = getCooldownMap()
  const key = `${userId}:${keySuffix}`
  const now = Date.now()
  const existing = map.get(key)

  if (existing) {
    if (existing.inFlight) {
      throw new KindleDeliveryError({
        statusCode: 429,
        code: 'KINDLE_IN_FLIGHT',
        retryable: true,
        message: 'A Kindle delivery for this book is already in progress. Please wait a moment.',
      })
    }
    if (now < existing.expiresAt) {
      const waitSec = Math.max(1, Math.ceil((existing.expiresAt - now) / 1000))
      throw new KindleDeliveryError({
        statusCode: 429,
        code: 'KINDLE_COOLDOWN',
        retryable: true,
        message: `Please wait ${waitSec}s before sending this book to your Kindle again.`,
      })
    }
  }

  map.set(key, { inFlight: true, expiresAt: now + COOLDOWN_MS })
  return key
}

function releaseCooldownLock(key: string, applyCooldown: boolean): void {
  const map = getCooldownMap()
  if (applyCooldown) {
    map.set(key, { inFlight: false, expiresAt: Date.now() + COOLDOWN_MS })
  } else {
    map.delete(key)
  }
}

async function createEphemeralKindleWorkspace(): Promise<string> {
  const baseDir =
    process.env.KINDLE_TEMP_DIR ||
    (process.platform === 'linux' ? '/tmp' : os.tmpdir())
  const workDir = path.join(baseDir, `mimirr-kindle-${nanoid(12)}`)
  await fs.promises.mkdir(workDir, { recursive: true })
  return workDir
}

async function cleanupEphemeralWorkspace(workDir: string): Promise<void> {
  try {
    await fs.promises.rm(workDir, { recursive: true, force: true })
  } catch (err) {
    logger.warn('Failed to clean up ephemeral Kindle workspace', {
      workDir,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

export class KindleDeliveryError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly retryable: boolean

  constructor(params: {
    statusCode: number
    code: string
    message: string
    retryable?: boolean
  }) {
    super(params.message)
    this.name = 'KindleDeliveryError'
    this.statusCode = params.statusCode
    this.code = params.code
    this.retryable = params.retryable ?? false
  }
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n\0"]/g, ' ').replace(/\s+/g, ' ').trim()
}

function toSafeAsciiFilename(
  bookTitle: string,
  bookAuthor: string,
  ext: '.epub' | '.pdf'
): string {
  const raw = bookAuthor && bookAuthor !== 'Unknown Author'
    ? `${bookTitle} - ${bookAuthor}`
    : bookTitle
  const ascii = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 _.-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90)
    .trim()

  const stem = ascii || 'ebook'
  return `${stem}${ext}`
}

function isRetryableDeliveryError(err: unknown): boolean {
  if (err instanceof KindlePipelineError) {
    return err.retryable
  }
  if (typeof err === 'object' && err !== null) {
    const responseCode = (err as { responseCode?: unknown }).responseCode
    if (
      typeof responseCode === 'number' &&
      (responseCode === 421 ||
        responseCode === 450 ||
        responseCode === 451 ||
        responseCode === 454)
    ) {
      return true
    }
    const code = (err as { code?: unknown }).code
    if (
      typeof code === 'string' &&
      ['ETIMEDOUT', 'ECONNRESET', 'ESOCKET', 'EAI_AGAIN', 'ECONNREFUSED'].includes(
        code
      )
    ) {
      return true
    }
  }
  return false
}

function formatConciseDeliveryError(err: unknown): string {
  if (err instanceof KindlePipelineError) {
    return err.userMessage
  }
  if (err instanceof KindleDeliveryError) {
    return err.message
  }
  if (err instanceof Error) {
    const msg = err.message.replace(/\s+/g, ' ').trim()
    return msg.length > 220 ? `${msg.slice(0, 217)}...` : msg
  }
  return 'Unknown Kindle delivery error'
}

function createFallbackCoverFetcher(
  ebookConfig: { url: string; apiKey: string },
  bookshelfId: number,
  cachedCoverUrl?: string | null
): () => Promise<Buffer | null> {
  return async () => {
    const candidates: Array<{ url: string; safeUrl: string; headers?: Record<string, string> }> = [
      {
        url: `${ebookConfig.url}/api/v1/mediacover/books/${bookshelfId}/cover.jpg`,
        safeUrl: `${ebookConfig.url}/api/v1/mediacover/books/${bookshelfId}/cover.jpg`,
        headers: { 'X-Api-Key': ebookConfig.apiKey },
      },
    ]

    if (cachedCoverUrl && /^https?:\/\//i.test(cachedCoverUrl)) {
      const stripped = cachedCoverUrl.split('?')[0]
      candidates.push({ url: cachedCoverUrl, safeUrl: stripped })
    }

    for (const candidate of candidates) {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), COVER_FETCH_TIMEOUT_MS)
      try {
        const response = await fetch(candidate.url, {
          headers: candidate.headers,
          signal: controller.signal,
        })
        if (!response.ok) continue

        const contentType = (response.headers.get('content-type') || '').toLowerCase()
        if (!contentType.startsWith('image/')) continue

        const arrBuf = await response.arrayBuffer()
        if (arrBuf.byteLength === 0 || arrBuf.byteLength > MAX_COVER_DOWNLOAD_BYTES) {
          continue
        }
        return Buffer.from(arrBuf)
      } catch (err) {
        logger.debug('Fallback cover fetch failed for Kindle pre-flight', {
          targetUrl: candidate.safeUrl,
          error: err instanceof Error ? err.message : String(err),
        })
      } finally {
        clearTimeout(timeoutId)
      }
    }

    return null
  }
}

async function sendPreparedArtifactEmail(params: {
  config: KindleConfig
  recipientEmail: string
  bookTitle: string
  bookAuthor: string
  artifact: PreparedKindleArtifact
}): Promise<void> {
  const fromName = sanitizeHeader(params.config.fromName || 'Mimirr Library')
  const fromEmail = params.config.fromEmail.trim()
  const subjectTitle = sanitizeHeader(params.bookTitle) || 'Mimirr eBook'
  const filename = toSafeAsciiFilename(
    params.bookTitle,
    params.bookAuthor,
    params.artifact.finalExtension
  )

  await enqueuePacedSmtpTask(async () => {
    const transporter = buildSmtpTransport(params.config)
    try {
      await transporter.sendMail({
        from: { name: fromName, address: fromEmail },
        envelope: { from: fromEmail, to: [params.recipientEmail] },
        to: params.recipientEmail,
        subject: subjectTitle,
        text: `Sent via Mimirr: ${params.bookTitle} by ${params.bookAuthor}\n`,
        attachments: [
          {
            filename,
            content: fs.createReadStream(params.artifact.outputFilePath),
            contentType: params.artifact.mimeType,
          },
        ],
      })
    } finally {
      transporter.close()
    }
  })
}

function getIdLookupVariants(bookId: string): string[] {
  const trimmed = bookId.trim()
  const stripped = trimmed.replace(/^(work:|edition:)/i, '')
  return Array.from(new Set([trimmed, stripped, `work:${stripped}`].filter(Boolean)))
}

/**
 * Notify the requesting reader and admins when an automatic Kindle delivery permanently fails.
 */
async function notifyKindleDeliveryFailure(params: {
  requestId: number
  userId: number
  username: string
  bookTitle: string
  error: string
}): Promise<void> {
  try {
    const { NotificationService } = await import('./notification.service')
    const readerDelivery = await NotificationService.deliverToUser(params.userId, {
      type: 'reader_kindle_error',
      title: 'Kindle delivery failed',
      message: `${params.bookTitle} could not be sent to your Kindle: ${params.error}`,
      link: '/requests',
      tag: `request-${params.requestId}`,
    })
    const readerReceived = !readerDelivery.skipped

    const adminIds = await NotificationService.getAdminUserIds()
    for (const adminId of adminIds) {
      if (adminId === params.userId && readerReceived) continue
      await NotificationService.deliverToUser(adminId, {
        type: 'kindle_error',
        title: 'Kindle delivery failed',
        message: `${params.bookTitle} could not be sent to ${params.username}'s Kindle: ${params.error}`,
        link: '/requests/all',
        tag: `request-${params.requestId}`,
      })
    }
  } catch (error) {
    logger.error('Failed to alert about Kindle delivery failure', {
      requestId: params.requestId,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

export class KindleService {
  /**
   * Race-proof automated delivery sweep for all pending ebook requests that are Available.
   * Groups requests by bookshelfId so the Phase 3 pipeline runs once per book per sweep.
   */
  static async processPendingDeliveries(): Promise<{
    processed: number
    sent: number
    retried: number
    failed: number
  }> {
    if (globalForKindle.__mimirrKindleSweepRunning) {
      logger.debug('Kindle delivery sweep already in progress; skipping overlapping trigger')
      return { processed: 0, sent: 0, retried: 0, failed: 0 }
    }

    const kindleConfig = await getKindleConfig()
    if (!kindleConfig.enabled || !kindleConfig.configured) {
      return { processed: 0, sent: 0, retried: 0, failed: 0 }
    }

    const ebookConfig = await getInstanceConfig('ebook')
    if (!ebookConfig.configured) {
      logger.debug('Kindle delivery sweep skipped: ebook Bookshelf instance is not configured')
      return { processed: 0, sent: 0, retried: 0, failed: 0 }
    }

    globalForKindle.__mimirrKindleSweepRunning = true
    let processed = 0
    let sent = 0
    let retried = 0
    let failed = 0

    try {
      const candidates = await db
        .select({
          request: requests,
          userKindleEmail: users.kindleEmail,
          username: users.username,
        })
        .from(requests)
        .innerJoin(users, eq(requests.userId, users.id))
        .where(
          and(
            eq(requests.instance, 'ebook'),
            inArray(requests.status, ['available', 'Available']),
            eq(requests.sendToKindle, true),
            eq(requests.kindleDeliveryStatus, 'pending')
          )
        )

      if (candidates.length === 0) {
        return { processed: 0, sent: 0, retried: 0, failed: 0 }
      }

      interface ClaimedCandidate {
        request: typeof candidates[number]['request']
        recipientEmail: string
        username: string
        bookshelfId: number
        bookTitle: string
        bookAuthor: string
        cachedCoverUrl: string | null
      }

      const groupedByBookshelfId = new Map<number, ClaimedCandidate[]>()

      for (const row of candidates) {
        const claimed = await db
          .update(requests)
          .set({ kindleDeliveryStatus: 'processing' })
          .where(
            and(
              eq(requests.id, row.request.id),
              eq(requests.kindleDeliveryStatus, 'pending')
            )
          )
          .returning({ id: requests.id })

        if (claimed.length === 0) {
          continue
        }

        processed += 1
        const nextAttempts = (row.request.kindleAttempts ?? 0) + 1
        const recipientEmail = (row.userKindleEmail ?? '').trim().toLowerCase()

        if (!recipientEmail || !KINDLE_EMAIL_REGEX.test(recipientEmail)) {
          await db
            .update(requests)
            .set({
              kindleDeliveryStatus: 'failed',
              kindleAttempts: nextAttempts,
              kindleError: 'Missing valid @kindle.com address on your profile',
            })
            .where(eq(requests.id, row.request.id))
          failed += 1
          await notifyKindleDeliveryFailure({
            requestId: row.request.id,
            userId: row.request.userId,
            username: row.username,
            bookTitle: 'A requested eBook',
            error: 'Missing valid @kindle.com address on the profile',
          })
          continue
        }

        const lookupForeignIds = Array.from(
          new Set(
            [row.request.foreignBookId, row.request.bookId].filter(
              (v): v is string => Boolean(v && v.trim())
            )
          )
        )

        let resolvedBookshelfId = row.request.bookshelfId ?? null
        let resolvedTitle = 'Unknown Book'
        let resolvedAuthor = 'Unknown Author'
        let cachedCoverUrl: string | null = null

        if (lookupForeignIds.length > 0) {
          const libMatch = await db
            .select()
            .from(libraryBooks)
            .where(
              and(
                eq(libraryBooks.instance, 'ebook'),
                inArray(libraryBooks.foreignBookId, lookupForeignIds)
              )
            )
            .limit(1)

          if (libMatch[0]) {
            if (!resolvedBookshelfId) {
              resolvedBookshelfId = libMatch[0].bookshelfId
            }
            if (libMatch[0].title) resolvedTitle = libMatch[0].title
            if (libMatch[0].authorName) resolvedAuthor = libMatch[0].authorName
          }

          const cacheMatch = await db
            .select()
            .from(bookCache)
            .where(inArray(bookCache.id, lookupForeignIds))
            .limit(1)

          if (cacheMatch[0]) {
            if (resolvedTitle === 'Unknown Book' && cacheMatch[0].title) {
              resolvedTitle = cacheMatch[0].title
            }
            if (resolvedAuthor === 'Unknown Author' && cacheMatch[0].author) {
              resolvedAuthor = cacheMatch[0].author
            }
            cachedCoverUrl = cacheMatch[0].coverImage ?? null
          }
        }

        if (!resolvedBookshelfId) {
          await db
            .update(requests)
            .set({
              kindleDeliveryStatus: nextAttempts >= MAX_DELIVERY_ATTEMPTS ? 'failed' : 'pending',
              kindleAttempts: nextAttempts,
              kindleError: 'Bookshelf book ID is not yet linked for this eBook',
            })
            .where(eq(requests.id, row.request.id))
          if (nextAttempts >= MAX_DELIVERY_ATTEMPTS) {
            failed += 1
            await notifyKindleDeliveryFailure({
              requestId: row.request.id,
              userId: row.request.userId,
              username: row.username,
              bookTitle: resolvedTitle,
              error: 'Bookshelf book ID is not yet linked for this eBook',
            })
          } else {
            retried += 1
          }
          continue
        }

        const list = groupedByBookshelfId.get(resolvedBookshelfId) ?? []
        list.push({
          request: row.request,
          recipientEmail,
          username: row.username,
          bookshelfId: resolvedBookshelfId,
          bookTitle: resolvedTitle,
          bookAuthor: resolvedAuthor,
          cachedCoverUrl,
        })
        groupedByBookshelfId.set(resolvedBookshelfId, list)
      }

      const maxBytes = Math.round(kindleConfig.maxAttachmentSizeMiB * 1024 * 1024)

      for (const [bookshelfId, batch] of groupedByBookshelfId.entries()) {
        const primary = batch[0]
        const tempWorkDir = await createEphemeralKindleWorkspace()
        let preparedArtifact: PreparedKindleArtifact | null = null
        let prepError: unknown = null

        try {
          const bookFiles = await BookshelfService.getBookFiles(ebookConfig, bookshelfId)
          const bestFile = selectBestBookFile(bookFiles)
          if (!bestFile) {
            throw new KindlePipelineError({
              code: 'CORRUPT_EBOOK',
              retryable: false,
              message: `No supported eBook file found in Bookshelf for bookId=${bookshelfId}`,
              userMessage: 'No supported eBook file (.epub, .kepub, .azw3, .mobi, .pdf) found',
            })
          }

          const extension = detectSupportedEbookExtension(bestFile.path)
          if (!extension) {
            throw new KindlePipelineError({
              code: 'CORRUPT_EBOOK',
              retryable: false,
              message: `Unsupported extension for file: ${bestFile.path}`,
              userMessage: 'No supported eBook format found for Kindle delivery',
            })
          }

          const localPath = await resolveJailedLocalBookPath(bestFile.path, kindleConfig)
          preparedArtifact = await prepareKindleDeliverable({
            localPath,
            extension,
            expectedSize: bestFile.size,
            tempWorkDir,
            bookTitle: primary.bookTitle,
            bookAuthor: primary.bookAuthor,
            maxBytes,
            fetchFallbackCover: createFallbackCoverFetcher(
              ebookConfig,
              bookshelfId,
              primary.cachedCoverUrl
            ),
          })
        } catch (err) {
          prepError = err
        }

        try {
          for (const item of batch) {
            const nextAttempts = (item.request.kindleAttempts ?? 0) + 1

            if (prepError || !preparedArtifact) {
              const retryable = isRetryableDeliveryError(prepError)
              const conciseError = formatConciseDeliveryError(prepError)
              const finalStatus =
                retryable && nextAttempts < MAX_DELIVERY_ATTEMPTS ? 'pending' : 'failed'

              await db
                .update(requests)
                .set({
                  kindleDeliveryStatus: finalStatus,
                  kindleAttempts: nextAttempts,
                  kindleError: conciseError,
                })
                .where(eq(requests.id, item.request.id))

              if (finalStatus === 'pending') {
                retried += 1
                logger.warn('Kindle pre-flight failed with retryable error; re-queued', {
                  requestId: item.request.id,
                  bookshelfId,
                  attempt: nextAttempts,
                  error: conciseError,
                })
              } else {
                failed += 1
                await notifyKindleDeliveryFailure({
                  requestId: item.request.id,
                  userId: item.request.userId,
                  username: item.username,
                  bookTitle: item.bookTitle,
                  error: conciseError,
                })
                logger.error('Kindle pre-flight failed permanently', {
                  requestId: item.request.id,
                  bookshelfId,
                  attempt: nextAttempts,
                  error: conciseError,
                })
              }
              continue
            }

            try {
              await sendPreparedArtifactEmail({
                config: kindleConfig,
                recipientEmail: item.recipientEmail,
                bookTitle: item.bookTitle,
                bookAuthor: item.bookAuthor,
                artifact: preparedArtifact,
              })

              await db
                .update(requests)
                .set({
                  kindleDeliveryStatus: 'sent',
                  kindleSentAt: new Date(),
                  kindleError: null,
                  kindleAttempts: nextAttempts,
                })
                .where(eq(requests.id, item.request.id))

              sent += 1
              logger.info('Sent eBook to Kindle automatically', {
                requestId: item.request.id,
                userId: item.request.userId,
                bookshelfId,
                extension: preparedArtifact.finalExtension,
                sizeBytes: preparedArtifact.sizeBytes,
                repairsApplied: preparedArtifact.repairsApplied,
              })
            } catch (sendErr) {
              const retryable = isRetryableDeliveryError(sendErr)
              const conciseError = formatConciseDeliveryError(sendErr)
              const finalStatus =
                retryable && nextAttempts < MAX_DELIVERY_ATTEMPTS ? 'pending' : 'failed'

              await db
                .update(requests)
                .set({
                  kindleDeliveryStatus: finalStatus,
                  kindleAttempts: nextAttempts,
                  kindleError: conciseError,
                })
                .where(eq(requests.id, item.request.id))

              if (finalStatus === 'pending') {
                retried += 1
                logger.warn('Kindle SMTP send failed with retryable error; re-queued', {
                  requestId: item.request.id,
                  attempt: nextAttempts,
                  error: conciseError,
                })
              } else {
                failed += 1
                await notifyKindleDeliveryFailure({
                  requestId: item.request.id,
                  userId: item.request.userId,
                  username: item.username,
                  bookTitle: item.bookTitle,
                  error: conciseError,
                })
                logger.error('Kindle SMTP send failed permanently', {
                  requestId: item.request.id,
                  attempt: nextAttempts,
                  error: conciseError,
                })
              }
            }
          }
        } finally {
          await cleanupEphemeralWorkspace(tempWorkDir)
        }
      }

      if (sent > 0) {
        import('./ready-alert.service')
          .then(({ ReadyAlertService }) => ReadyAlertService.processReadyAlerts())
          .catch((err) => {
            logger.error('Destination-ready sweep failed after Kindle deliveries', {
              error: err instanceof Error ? err.message : String(err),
            })
          })
      }

      return { processed, sent, retried, failed }
    } finally {
      globalForKindle.__mimirrKindleSweepRunning = false
    }
  }

  /**
   * On-demand delivery for an Available eBook to the authenticated user's saved Kindle address.
   */
  static async sendBookToUserKindle(params: {
    userId: number
    bookId: string
    requestId?: number
    isResend?: boolean
  }): Promise<{
    success: true
    deliveryStatus: 'sent'
    repairsApplied: string[]
    finalExtension: '.epub' | '.pdf'
    sizeBytes: number
    message: string
  }> {
    const kindleConfig = await getKindleConfig()
    if (!kindleConfig.enabled || !kindleConfig.configured) {
      throw new KindleDeliveryError({
        statusCode: 503,
        code: 'KINDLE_NOT_CONFIGURED',
        message: 'Send to Kindle is not enabled or configured by an administrator',
      })
    }

    const ebookConfig = await getInstanceConfig('ebook')
    if (!ebookConfig.configured) {
      throw new KindleDeliveryError({
        statusCode: 503,
        code: 'BOOKSHELF_NOT_CONFIGURED',
        message: 'eBook Bookshelf instance is not configured',
      })
    }

    const userRows = await db
      .select({
        id: users.id,
        kindleEmail: users.kindleEmail,
      })
      .from(users)
      .where(eq(users.id, params.userId))
      .limit(1)

    const userKindleEmail = (userRows[0]?.kindleEmail ?? '').trim().toLowerCase()
    if (!userKindleEmail || !KINDLE_EMAIL_REGEX.test(userKindleEmail)) {
      throw new KindleDeliveryError({
        statusCode: 400,
        code: 'MISSING_KINDLE_EMAIL',
        message: 'Missing valid @kindle.com address on your profile',
      })
    }

    const lockKey = acquireCooldownLock(params.userId, params.bookId)
    const tempWorkDir = await createEphemeralKindleWorkspace()
    let applyCooldown = false

    try {
      const idVariants = getIdLookupVariants(params.bookId)

      const matchingUserRequest = params.requestId
        ? await db
            .select()
            .from(requests)
            .where(eq(requests.id, params.requestId))
            .limit(1)
        : await db
            .select()
            .from(requests)
            .where(
              and(
                eq(requests.userId, params.userId),
                eq(requests.instance, 'ebook'),
                or(
                  inArray(requests.bookId, idVariants),
                  inArray(requests.foreignBookId, idVariants)
                )
              )
            )
            .orderBy(desc(requests.requestedAt))
            .limit(1)

      const userReqRow = matchingUserRequest[0] ?? null

      // Also check any ebook request for this book (for shared library sends)
      const anyEbookRequest =
        userReqRow ??
        (
          await db
            .select()
            .from(requests)
            .where(
              and(
                eq(requests.instance, 'ebook'),
                or(
                  inArray(requests.bookId, idVariants),
                  inArray(requests.foreignBookId, idVariants)
                )
              )
            )
            .orderBy(desc(requests.requestedAt))
            .limit(1)
        )[0] ??
        null

      const lookupIds = Array.from(
        new Set([
          ...idVariants,
          ...(anyEbookRequest?.foreignBookId ? [anyEbookRequest.foreignBookId] : []),
          ...(anyEbookRequest?.bookId ? [anyEbookRequest.bookId] : []),
        ])
      )

      const libMatch = await db
        .select()
        .from(libraryBooks)
        .where(
          and(
            eq(libraryBooks.instance, 'ebook'),
            inArray(libraryBooks.foreignBookId, lookupIds)
          )
        )
        .limit(1)

      const cacheMatch = await db
        .select()
        .from(bookCache)
        .where(inArray(bookCache.id, lookupIds))
        .limit(1)

      let bookshelfId: number | null =
        libMatch[0]?.bookshelfId ?? anyEbookRequest?.bookshelfId ?? null
      let bookTitle = libMatch[0]?.title || cacheMatch[0]?.title || 'Unknown Book'
      let bookAuthor = libMatch[0]?.authorName || cacheMatch[0]?.author || 'Unknown Author'
      const cachedCoverUrl = cacheMatch[0]?.coverImage ?? null

      if (!bookshelfId) {
        for (const candidateId of lookupIds) {
          const check = await BookshelfService.checkBookInLibrary(
            ebookConfig,
            candidateId,
            bookTitle === 'Unknown Book' ? '' : bookTitle,
            bookAuthor === 'Unknown Author' ? '' : bookAuthor,
            'ebook'
          )
          if (check.exists && check.bookshelfId) {
            bookshelfId = check.bookshelfId
            break
          }
        }
      }

      if (!bookshelfId) {
        throw new KindleDeliveryError({
          statusCode: 404,
          code: 'BOOK_NOT_IN_LIBRARY',
          message: 'This eBook was not found in the Bookshelf library',
        })
      }

      const bookFiles = await BookshelfService.getBookFiles(ebookConfig, bookshelfId)
      const bestFile = selectBestBookFile(bookFiles)
      if (!bestFile) {
        throw new KindleDeliveryError({
          statusCode: 404,
          code: 'NO_SUPPORTED_EBOOK_FILE',
          message: 'No supported eBook file (.epub, .kepub, .azw3, .mobi, .pdf) found for this book',
        })
      }

      const extension = detectSupportedEbookExtension(bestFile.path)
      if (!extension) {
        throw new KindleDeliveryError({
          statusCode: 400,
          code: 'UNSUPPORTED_FORMAT',
          message: 'Book file format is not supported for Kindle delivery',
        })
      }

      const localPath = await resolveJailedLocalBookPath(bestFile.path, kindleConfig)
      const maxBytes = Math.round(kindleConfig.maxAttachmentSizeMiB * 1024 * 1024)

      const artifact = await prepareKindleDeliverable({
        localPath,
        extension,
        expectedSize: bestFile.size,
        tempWorkDir,
        bookTitle,
        bookAuthor,
        maxBytes,
        forceRefreshIdentifier: Boolean(params.isResend),
        fetchFallbackCover: createFallbackCoverFetcher(
          ebookConfig,
          bookshelfId,
          cachedCoverUrl
        ),
      })

      await sendPreparedArtifactEmail({
        config: kindleConfig,
        recipientEmail: userKindleEmail,
        bookTitle,
        bookAuthor,
        artifact,
      })

      applyCooldown = true

      if (userReqRow && userReqRow.userId === params.userId) {
        await db
          .update(requests)
          .set({
            kindleDeliveryStatus: 'sent',
            kindleSentAt: new Date(),
            kindleError: null,
            kindleAttempts: (userReqRow.kindleAttempts ?? 0) + 1,
            notifiedAvailableAt: new Date(),
            readyDestination: 'kindle',
          })
          .where(eq(requests.id, userReqRow.id))
      }

      logger.info('On-demand Send to Kindle succeeded', {
        userId: params.userId,
        bookId: params.bookId,
        bookshelfId,
        extension: artifact.finalExtension,
        sizeBytes: artifact.sizeBytes,
        repairsApplied: artifact.repairsApplied,
      })

      const { NotificationService } = await import('./notification.service')
      await NotificationService.deliverToUser(params.userId, {
        type: 'kindle_ready',
        title: 'Ready on your Kindle',
        message: `${bookTitle} is ready on your Kindle.`,
        link: '/requests',
        tag: userReqRow ? `request-${userReqRow.id}` : undefined,
      })

      return {
        success: true,
        deliveryStatus: 'sent',
        repairsApplied: artifact.repairsApplied,
        finalExtension: artifact.finalExtension,
        sizeBytes: artifact.sizeBytes,
        message: 'Book sent to your Kindle',
      }
    } catch (err) {
      if (err instanceof KindleDeliveryError) {
        throw err
      }
      if (err instanceof KindlePipelineError) {
        throw new KindleDeliveryError({
          statusCode: err.retryable ? 503 : 400,
          code: err.code,
          retryable: err.retryable,
          message: err.userMessage,
        })
      }
      throw new KindleDeliveryError({
        statusCode: 502,
        code: 'KINDLE_SEND_FAILED',
        retryable: isRetryableDeliveryError(err),
        message: formatConciseDeliveryError(err),
      })
    } finally {
      releaseCooldownLock(lockKey, applyCooldown)
      await cleanupEphemeralWorkspace(tempWorkDir)
    }
  }

  /**
   * Admin diagnostic: Verify SMTP credentials and send a plain-text test email.
   */
  static async testSmtpConnection(
    configInput: Partial<KindleSettingsInput> | undefined,
    testRecipientEmail: string
  ): Promise<{ success: true; message: string }> {
    const stored = await getKindleConfig()
    const merged = {
      smtpHost: (configInput?.smtpHost ?? stored.smtpHost).trim(),
      smtpPort: configInput?.smtpPort ?? stored.smtpPort,
      smtpSecure: configInput?.smtpSecure ?? stored.smtpSecure,
      smtpUsername: (configInput?.smtpUsername ?? stored.smtpUsername).trim(),
      smtpPassword:
        configInput?.smtpPassword && configInput.smtpPassword.length > 0
          ? configInput.smtpPassword
          : stored.smtpPassword,
      fromEmail: (configInput?.fromEmail ?? stored.fromEmail).trim(),
      fromName: (configInput?.fromName ?? stored.fromName).trim() || 'Mimirr Library',
    }

    if (!merged.smtpHost || !merged.fromEmail || !testRecipientEmail.trim()) {
      throw new KindleDeliveryError({
        statusCode: 400,
        code: 'INVALID_SMTP_TEST_CONFIG',
        message: 'SMTP host, From email, and test recipient email are required',
      })
    }

    const transporter = buildSmtpTransport(merged)
    try {
      await transporter.verify()
      await transporter.sendMail({
        from: { name: sanitizeHeader(merged.fromName), address: merged.fromEmail },
        envelope: { from: merged.fromEmail, to: [testRecipientEmail.trim()] },
        to: testRecipientEmail.trim(),
        subject: 'Mimirr SMTP Test Successful',
        text: 'This is a diagnostic email from Mimirr confirming your Kindle SMTP relay settings are working.\n',
      })
      return {
        success: true,
        message: `SMTP connection verified and test email sent to ${testRecipientEmail.trim()}`,
      }
    } finally {
      transporter.close()
    }
  }

  /**
   * Admin diagnostic: Verify local library mount readability and test resolving a real Bookshelf file.
   */
  static async verifyLibraryMount(
    configInput?: Partial<
      Pick<KindleSettingsInput, 'bookshelfRemotePathPrefix' | 'mimirrLocalPathPrefix'>
    >
  ): Promise<{
    success: true
    localMountRoot: string
    sampleFileChecked: string | null
    message: string
  }> {
    const stored = await getKindleConfig()
    const bookshelfRemotePathPrefix = (
      configInput?.bookshelfRemotePathPrefix ?? stored.bookshelfRemotePathPrefix
    ).trim()
    const mimirrLocalPathPrefix = (
      configInput?.mimirrLocalPathPrefix ?? stored.mimirrLocalPathPrefix
    ).trim()

    if (!bookshelfRemotePathPrefix || !mimirrLocalPathPrefix) {
      throw new KindleDeliveryError({
        statusCode: 400,
        code: 'MISSING_MOUNT_PREFIX',
        message: 'Both Bookshelf path prefix and Mimirr local mount path are required',
      })
    }

    let realRoot: string
    try {
      realRoot = await fs.promises.realpath(path.resolve(mimirrLocalPathPrefix))
      const stat = await fs.promises.stat(realRoot)
      if (!stat.isDirectory()) {
        throw new Error('Configured local mount path is not a directory')
      }
      await fs.promises.access(realRoot, fs.constants.R_OK)
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : ''
      if (code === 'EACCES' || code === 'EPERM') {
        throw new KindleDeliveryError({
          statusCode: 400,
          code: 'MOUNT_PERMISSION_DENIED',
          message: `Read permission denied on ${mimirrLocalPathPrefix}. Ensure the container has group_add matching the host media GID (e.g. group_add: ["1000"]).`,
        })
      }
      throw new KindleDeliveryError({
        statusCode: 400,
        code: 'MOUNT_UNREACHABLE',
        message: `Local mount path "${mimirrLocalPathPrefix}" is unreadable: ${
          err instanceof Error ? err.message : String(err)
        }`,
      })
    }

    let sampleFileChecked: string | null = null
    const ebookConfig = await getInstanceConfig('ebook')
    if (ebookConfig.configured) {
      const libraryBooksList = await BookshelfService.getLibraryBooks(ebookConfig)
      const bookWithFile = libraryBooksList.find(
        (b: { id?: number; hasFile?: boolean; statistics?: { bookFileCount?: number } }) =>
          typeof b.id === 'number' &&
          (b.hasFile === true || (b.statistics?.bookFileCount ?? 0) > 0)
      )

      if (bookWithFile?.id) {
        const files = await BookshelfService.getBookFiles(ebookConfig, bookWithFile.id)
        const bestFile = selectBestBookFile(files)
        if (bestFile) {
          const resolvedSample = await resolveJailedLocalBookPath(bestFile.path, {
            bookshelfRemotePathPrefix,
            mimirrLocalPathPrefix,
          })
          await fs.promises.access(resolvedSample, fs.constants.R_OK)
          sampleFileChecked = resolvedSample
        }
      }
    }

    return {
      success: true,
      localMountRoot: realRoot,
      sampleFileChecked,
      message: sampleFileChecked
        ? `Mount readable at ${realRoot} and verified sample book: ${sampleFileChecked}`
        : `Mount readable at ${realRoot} (no Bookshelf eBook files available to sample yet)`,
    }
  }

  /**
   * User diagnostic: Generate a minimal valid OCF 3.3 EPUB (~2 KB) and email it to the user's Kindle.
   */
  static async sendTestKindleDocument(
    userId: number
  ): Promise<{ success: true; message: string }> {
    const kindleConfig = await getKindleConfig()
    if (!kindleConfig.enabled || !kindleConfig.configured) {
      throw new KindleDeliveryError({
        statusCode: 503,
        code: 'KINDLE_NOT_CONFIGURED',
        message: 'Send to Kindle is not enabled or configured by an administrator',
      })
    }

    const userRows = await db
      .select({ kindleEmail: users.kindleEmail })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)

    const userKindleEmail = (userRows[0]?.kindleEmail ?? '').trim().toLowerCase()
    if (!userKindleEmail || !KINDLE_EMAIL_REGEX.test(userKindleEmail)) {
      throw new KindleDeliveryError({
        statusCode: 400,
        code: 'MISSING_KINDLE_EMAIL',
        message: 'Save a valid @kindle.com or @free.kindle.com address first',
      })
    }

    const lockKey = acquireCooldownLock(userId, '__test_doc__')
    const tempWorkDir = await createEphemeralKindleWorkspace()
    let applyCooldown = false

    try {
      const uuid = `urn:uuid:${nanoid(16)}`
      const entries = new Map<string, Buffer>()
      entries.set(
        'META-INF/container.xml',
        Buffer.from(
          `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
          'utf8'
        )
      )
      entries.set(
        'OEBPS/content.opf',
        Buffer.from(
          `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="bookid" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${uuid}</dc:identifier>
    <dc:title>Mimirr Kindle Connection Verified</dc:title>
    <dc:creator>Mimirr Library</dc:creator>
    <dc:language>en</dc:language>
    <meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="page1" href="verification.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="page1"/>
  </spine>
</package>`,
          'utf8'
        )
      )
      entries.set(
        'OEBPS/nav.xhtml',
        Buffer.from(
          `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en">
  <head><title>Navigation</title></head>
  <body>
    <nav epub:type="toc" id="toc">
      <ol><li><a href="verification.xhtml">Connection Verified</a></li></ol>
    </nav>
  </body>
</html>`,
          'utf8'
        )
      )
      entries.set(
        'OEBPS/verification.xhtml',
        Buffer.from(
          `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="en">
  <head><title>Mimirr Kindle Connection Verified</title></head>
  <body>
    <h1>Mimirr Kindle Connection Verified</h1>
    <p>Your Mimirr library can successfully deliver eBooks to this Kindle address.</p>
  </body>
</html>`,
          'utf8'
        )
      )

      const epubBuffer = await buildCompliantEpubBuffer(entries)
      const outputFilePath = path.join(tempWorkDir, `mimirr-test-${nanoid(8)}.epub`)
      await fs.promises.writeFile(outputFilePath, epubBuffer)

      await sendPreparedArtifactEmail({
        config: kindleConfig,
        recipientEmail: userKindleEmail,
        bookTitle: 'Mimirr Kindle Connection Verified',
        bookAuthor: 'Mimirr Library',
        artifact: {
          outputFilePath,
          finalExtension: '.epub',
          mimeType: 'application/epub+zip',
          sizeBytes: epubBuffer.length,
          repairsApplied: [],
        },
      })

      applyCooldown = true
      return {
        success: true,
        message: `Test document sent to ${userKindleEmail}`,
      }
    } finally {
      releaseCooldownLock(lockKey, applyCooldown)
      await cleanupEphemeralWorkspace(tempWorkDir)
    }
  }
}

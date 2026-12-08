import { NextRequest, NextResponse } from 'next/server'
import { nanoid } from 'nanoid'
import { logger, requestContext } from '@/lib/utils/logger'

type Handler = (req: NextRequest, ...args: any[]) => Promise<NextResponse> | NextResponse

const SILENT_PATHS = new Set([
  '/api/health',
  '/api/logs',
  '/api/logs/view',
  '/api/logs/client',
])

const DEBUG_POLL_PATHS = new Set([
  '/api/auth/session',
  '/api/setup',
  '/api/notifications',
  '/api/requests/poll',
  '/api/settings/sync-status',
  '/api/admin/readarr/scan-status',
])

function formatZodIssues(issues: unknown[]): string | undefined {
  const formatted: string[] = []
  for (const issue of issues.slice(0, 10)) {
    if (!issue || typeof issue !== 'object') continue
    const issueRecord = issue as Record<string, unknown>
    const pathParts = Array.isArray(issueRecord.path)
      ? issueRecord.path.filter(
          (segment): segment is string | number =>
            typeof segment === 'string' || typeof segment === 'number'
        )
      : []
    const pathStr = pathParts.length > 0 ? pathParts.join('.') : 'body'
    const message =
      typeof issueRecord.message === 'string' && issueRecord.message.trim()
        ? issueRecord.message.trim()
        : 'Invalid value'
    formatted.push(`${pathStr}: ${message}`)
  }

  return formatted.length > 0 ? formatted.join('; ').slice(0, 500) : undefined
}

async function extractErrorLogContext(
  response: NextResponse
): Promise<Record<string, unknown>> {
  const context: Record<string, unknown> = { status: response.status }
  const contentType = response.headers.get('content-type') || ''

  try {
    if (contentType.includes('application/json')) {
      const body: unknown = await response.clone().json()
      if (body && typeof body === 'object') {
        const record = body as Record<string, unknown>
        if (typeof record.error === 'string' && record.error.trim()) {
          context.reason = record.error.trim().slice(0, 300)
        }

        if (
          record.details &&
          typeof record.details === 'object' &&
          'issues' in record.details &&
          Array.isArray((record.details as { issues?: unknown }).issues)
        ) {
          const validationErrors = formatZodIssues(
            (record.details as { issues: unknown[] }).issues
          )
          if (validationErrors) {
            context.validationErrors = validationErrors
          }
        } else if (typeof record.details === 'string' && record.details.trim()) {
          context.details = record.details.trim().slice(0, 300)
        }
      }
    } else if (contentType.includes('text/plain')) {
      const text = (await response.clone().text()).trim()
      if (text) {
        context.reason = text.slice(0, 300)
      }
    }
  } catch {
    // Ignore unreadable or empty error bodies
  }

  return context
}

/**
 * Higher-order function to wrap API handlers with logging and request context.
 * This ensures every log generated during the request lifecycle has a correlation ID.
 */
export function withLogging(handler: Handler) {
  return async (req: NextRequest, ...args: any[]) => {
    const requestId = nanoid(10)
    const startTime = Date.now()
    const { method, nextUrl } = req
    const url = nextUrl.pathname

    const isSilent = SILENT_PATHS.has(url)
    const isDebugPoll = DEBUG_POLL_PATHS.has(url)

    // Wrap the handler in the AsyncLocalStorage context
    return requestContext.run({ requestId }, async () => {
      try {
        if (!isSilent) {
          if (isDebugPoll) {
            logger.debug(`Incoming ${method} ${url}`)
          } else {
            logger.info(`Incoming ${method} ${url}`)
          }
        }
        
        const response = await handler(req, ...args)
        
        if (!isSilent) {
          const duration = Date.now() - startTime
          if (response.status < 400) {
            if (isDebugPoll) {
              logger.debug(`Completed ${method} ${url} - ${response.status} in ${duration}ms`)
            } else {
              logger.info(`Completed ${method} ${url} - ${response.status} in ${duration}ms`)
            }
          } else {
            const errorContext = await extractErrorLogContext(response)
            if (response.status >= 500) {
              logger.error(`Completed ${method} ${url} - ${response.status} in ${duration}ms`, errorContext)
            } else {
              logger.warn(`Completed ${method} ${url} - ${response.status} in ${duration}ms`, errorContext)
            }
          }
        }
        
        return response
      } catch (error) {
        const duration = Date.now() - startTime
        logger.error(`Failed ${method} ${url} after ${duration}ms`, error)
        
        // Re-throw or return a generic error response
        return NextResponse.json(
          { error: 'Internal Server Error', requestId },
          { status: 500 }
        )
      }
    })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { db, syncJobs } from '@/lib/db'
import { and, eq } from 'drizzle-orm'
import { logger } from '@/lib/utils/logger'
import { ReadarrJobOrchestrator } from '@/lib/services/orchestrator.service'
import {
  getInstanceConfig,
  INSTANCE_SETTINGS_MAP,
  parseBookshelfInstance,
} from '@/lib/services/bookshelf/instance-config'
import { requireAdmin, AuthError } from '@/lib/middleware/auth.middleware'
import { withLogging } from '@/lib/middleware/logging.middleware'

export const dynamic = 'force-dynamic'

export const POST = withLogging(async function POST(request: NextRequest) {
  try {
    // 1. Authorization Check
    try {
      await requireAdmin(request)
    } catch (e) {
      if (e instanceof AuthError) {
        logger.warn('Unauthorized access attempt to readarr start-scan route')
        return new NextResponse('Unauthorized', { status: 401 })
      }
      throw e
    }

    let body: { instance?: unknown } = {}
    try {
      body = await request.json()
    } catch {
      // Optional body
    }

    const instance = parseBookshelfInstance(
      body?.instance ?? request.nextUrl.searchParams.get('instance')
    )
    const meta = INSTANCE_SETTINGS_MAP[instance]

    // 2. Fetch Configuration (also ensures dual-instance schema)
    const cfg = await getInstanceConfig(instance)

    if (!cfg.configured) {
      return NextResponse.json(
        { error: `${meta.label} configuration missing. Cannot perform Baseline Sync.` },
        { status: 500 }
      )
    }

    const bookshelfConfig = {
      url: cfg.url,
      apiKey: cfg.apiKey,
    }

    // 3. Concurrency Lock per instance
    const activeJobs = await db
      .select()
      .from(syncJobs)
      .where(and(eq(syncJobs.instance, instance), eq(syncJobs.status, 'scanning')))
      .limit(1)

    if (activeJobs.length > 0) {
      const activeJob = activeJobs[0]
      const startedAt = new Date(activeJob.startedAt).getTime()
      const now = Date.now()

      // Fail-safe: Release lock if scanning for > 2 hours
      if (now - startedAt > 2 * 60 * 60 * 1000) {
        logger.warn(`Stale sync job detected (ID: ${activeJob.id}, instance: ${instance}). Clearing lock.`)
        await db.update(syncJobs)
          .set({
            status: 'error',
            currentLogMessage: 'Job timed out after 2 hours.',
            completedAt: new Date()
          })
          .where(eq(syncJobs.id, activeJob.id))
      } else {
        return NextResponse.json(
          { error: `A ${meta.label} scan is already in progress.`, jobId: activeJobs[0].id },
          { status: 409 }
        )
      }
    }

    // 4. Create new job
    const newJob = await db
      .insert(syncJobs)
      .values({
        instance,
        status: 'scanning',
        currentLogMessage: `Initializing ${meta.label} scan...`,
      })
      .returning()

    const jobId = newJob[0].id

    // 5. Start Background Execution
    const runOrchestrator = async () => {
      await ReadarrJobOrchestrator.startJob(jobId, bookshelfConfig, instance)
    }

    // Kick off in background
    runOrchestrator().catch((err) => {
      logger.error('Unhandled error in background orchestrator', { instance, error: err instanceof Error ? err.message : err })
    })

    return NextResponse.json(
      { success: true, instance, message: 'Scan accepted and started in background.', jobId },
      { status: 202 }
    )
  } catch (error) {
    logger.error('Error starting readarr scan', { error: error instanceof Error ? error.message : error })
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 }
    )
  }
});

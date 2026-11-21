import { db, syncJobs, type BookshelfInstance } from '@/lib/db'
import { eq } from 'drizzle-orm'
import { SyncService } from './sync.service'
import { logger } from '@/lib/utils/logger'
import type { BookshelfConfig } from '@/types/bookshelf.types'

export class ReadarrJobOrchestrator {
  static async startJob(
    jobId: number,
    config: BookshelfConfig,
    instance: BookshelfInstance = 'ebook'
  ): Promise<void> {
    try {
      logger.info('Orchestrator starting Readarr job', { jobId, instance })
      logger.debug('Readarr job configuration', { jobId, instance, configUrl: config.url })

      // 1. Mark job as scanning
      await db.update(syncJobs)
        .set({ status: 'scanning', currentLogMessage: `Starting Baseline Sync with Readarr (${instance})...` })
        .where(eq(syncJobs.id, jobId))

      // 2. Run Baseline Sync
      const report = await SyncService.reconcileWithReadarr(config, jobId, instance)

      // 3. Mark job as complete
      await db.update(syncJobs)
        .set({
          status: 'complete',
          currentLogMessage: `Scan successfully completed. Added ${report.added} ghosts, removed ${report.orphaned} orphans, purged ${report.purged} metadata caches.`,
          completedAt: new Date()
        })
        .where(eq(syncJobs.id, jobId))

      logger.info('Orchestrator completed Readarr job successfully', { jobId })
      logger.trace('Job execution report', { jobId, report })

    } catch (error: any) {
      logger.error('Orchestrator encountered error during Readarr job', { error: error instanceof Error ? error.message : error, jobId })

      try {
        await db.update(syncJobs)
          .set({
            status: 'error',
            currentLogMessage: `Error: ${error.message || 'Unknown error occurred'}`,
            completedAt: new Date()
          })
          .where(eq(syncJobs.id, jobId))
      } catch (dbError) {
        logger.error('Failed to update sync job error status', { error: dbError, jobId })
      }
    }
  }
}

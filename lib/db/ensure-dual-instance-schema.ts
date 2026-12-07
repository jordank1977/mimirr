import { libsqlClient } from './index'
import { logger } from '@/lib/utils/logger'
import {
  applyDualInstanceMigration,
  isAudioProfileName,
} from './schema-migrations'

export { isAudioProfileName }

const globalForSchema = globalThis as unknown as {
  __mimirr_dual_schema_promise?: Promise<void>
}

async function runDualInstanceMigration(): Promise<void> {
  try {
    await applyDualInstanceMigration(libsqlClient, logger)
  } catch (error) {
    logger.error('[DB Migration] Failed to ensure dual-instance schema', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

/**
 * Idempotently upgrades existing SQLite databases to support dual Bookshelf instances.
 * Safe to invoke multiple times concurrently; executes once per process.
 */
export async function ensureDualInstanceSchema(): Promise<void> {
  if (!globalForSchema.__mimirr_dual_schema_promise) {
    globalForSchema.__mimirr_dual_schema_promise = runDualInstanceMigration()
  }
  return globalForSchema.__mimirr_dual_schema_promise
}

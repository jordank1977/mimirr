import { libsqlClient } from './index'
import { logger } from '@/lib/utils/logger'
import { applyKindleMigration } from './schema-migrations'

const globalForKindleSchema = globalThis as unknown as {
  __mimirr_kindle_schema_promise?: Promise<void>
}

async function runKindleSchemaMigration(): Promise<void> {
  try {
    await applyKindleMigration(libsqlClient, logger)
  } catch (error) {
    logger.error('[DB Migration] Failed to ensure Kindle schema', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

/**
 * Idempotently upgrades existing SQLite databases with Send to Kindle columns
 * and resets any interrupted 'processing' deliveries back to 'pending' on boot.
 */
export async function ensureKindleSchema(): Promise<void> {
  if (!globalForKindleSchema.__mimirr_kindle_schema_promise) {
    globalForKindleSchema.__mimirr_kindle_schema_promise = runKindleSchemaMigration()
  }
  return globalForKindleSchema.__mimirr_kindle_schema_promise
}

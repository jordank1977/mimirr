import type { Row } from '@libsql/client'
import { libsqlClient } from './index'
import { logger } from '@/lib/utils/logger'

const globalForKindleSchema = globalThis as unknown as {
  __mimirr_kindle_schema_promise?: Promise<void>
}

async function runKindleSchemaMigration(): Promise<void> {
  const client = libsqlClient

  try {
    // 1. Ensure Kindle columns on `users`
    const usersInfo = await client.execute(`PRAGMA table_info('users')`)
    if (usersInfo.rows.length > 0) {
      const userCols = new Set(usersInfo.rows.map((row: Row) => String(row.name)))

      if (!userCols.has('kindle_email')) {
        await client.execute(`ALTER TABLE users ADD COLUMN kindle_email TEXT`)
        logger.info('[DB Migration] Added kindle_email column to users table')
      }

      if (!userCols.has('auto_send_to_kindle')) {
        await client.execute(
          `ALTER TABLE users ADD COLUMN auto_send_to_kindle INTEGER NOT NULL DEFAULT 0`
        )
        logger.info('[DB Migration] Added auto_send_to_kindle column to users table')
      }
    }

    // 2. Ensure Kindle columns on `requests` + cold-boot crash recovery
    const requestsInfo = await client.execute(`PRAGMA table_info('requests')`)
    if (requestsInfo.rows.length > 0) {
      const requestCols = new Set(requestsInfo.rows.map((row: Row) => String(row.name)))

      if (!requestCols.has('send_to_kindle')) {
        await client.execute(
          `ALTER TABLE requests ADD COLUMN send_to_kindle INTEGER NOT NULL DEFAULT 0`
        )
        logger.info('[DB Migration] Added send_to_kindle column to requests table')
      }

      if (!requestCols.has('kindle_delivery_status')) {
        await client.execute(
          `ALTER TABLE requests ADD COLUMN kindle_delivery_status TEXT NOT NULL DEFAULT 'none'`
        )
        logger.info('[DB Migration] Added kindle_delivery_status column to requests table')
      }

      if (!requestCols.has('kindle_sent_at')) {
        await client.execute(`ALTER TABLE requests ADD COLUMN kindle_sent_at INTEGER`)
        logger.info('[DB Migration] Added kindle_sent_at column to requests table')
      }

      if (!requestCols.has('kindle_error')) {
        await client.execute(`ALTER TABLE requests ADD COLUMN kindle_error TEXT`)
        logger.info('[DB Migration] Added kindle_error column to requests table')
      }

      if (!requestCols.has('kindle_attempts')) {
        await client.execute(
          `ALTER TABLE requests ADD COLUMN kindle_attempts INTEGER NOT NULL DEFAULT 0`
        )
        logger.info('[DB Migration] Added kindle_attempts column to requests table')
      }

      // Cold-boot crash recovery: reset any interrupted 'processing' deliveries to 'pending'
      const resetResult = await client.execute(
        `UPDATE requests SET kindle_delivery_status = 'pending' WHERE kindle_delivery_status = 'processing'`
      )
      if (resetResult.rowsAffected > 0) {
        logger.info('[DB Migration] Reset interrupted Kindle deliveries to pending', {
          recoveredCount: resetResult.rowsAffected,
        })
      }
    }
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

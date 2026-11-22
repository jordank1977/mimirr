import type { Row } from '@libsql/client'
import { libsqlClient } from './index'
import { logger } from '@/lib/utils/logger'

const globalForSchema = globalThis as unknown as {
  __mimirr_dual_schema_promise?: Promise<void>
}

const AUDIO_PROFILE_NAME_REGEX = /\b(spoken|audiobooks?|audio|mp3|m4b|flac)\b/i

export function isAudioProfileName(name: string | null | undefined): boolean {
  return Boolean(name && AUDIO_PROFILE_NAME_REGEX.test(name.trim()))
}

async function runDualInstanceMigration(): Promise<void> {
  const client = libsqlClient

  try {
    // 1. Ensure `instance` column on `requests`
    const requestsInfo = await client.execute(`PRAGMA table_info('requests')`)
    if (requestsInfo.rows.length > 0) {
      const hasInstance = requestsInfo.rows.some(
        (row: Row) => String(row.name) === 'instance'
      )
      if (!hasInstance) {
        await client.execute(
          `ALTER TABLE requests ADD COLUMN instance TEXT NOT NULL DEFAULT 'ebook'`
        )
        logger.info('[DB Migration] Added instance column to requests table')
      }
    }

    // 2. Ensure `instance` column on `sync_jobs`
    const syncJobsInfo = await client.execute(`PRAGMA table_info('sync_jobs')`)
    if (syncJobsInfo.rows.length > 0) {
      const hasInstance = syncJobsInfo.rows.some(
        (row: Row) => String(row.name) === 'instance'
      )
      if (!hasInstance) {
        await client.execute(
          `ALTER TABLE sync_jobs ADD COLUMN instance TEXT NOT NULL DEFAULT 'ebook'`
        )
        logger.info('[DB Migration] Added instance column to sync_jobs table')
      }
    }

    // 3. Migrate `quality_profile_configs` to composite unique index (instance, profile_id)
    const qpInfo = await client.execute(
      `PRAGMA table_info('quality_profile_configs')`
    )
    if (qpInfo.rows.length > 0) {
      const qpIndexes = await client.execute(
        `PRAGMA index_list('quality_profile_configs')`
      )
      const hasCompositeIndex = qpIndexes.rows.some(
        (row: Row) =>
          String(row.name) ===
          'quality_profile_configs_instance_profile_id_unique'
      )
      const hasLegacyUnique = qpIndexes.rows.some(
        (row: Row) =>
          Number(row.unique) === 1 &&
          String(row.name) !==
            'quality_profile_configs_instance_profile_id_unique'
      )
      const hasInstanceCol = qpInfo.rows.some(
        (row: Row) => String(row.name) === 'instance'
      )

      if (!hasCompositeIndex || hasLegacyUnique || !hasInstanceCol) {
        const instanceSelect = hasInstanceCol
          ? `COALESCE(instance, 'ebook')`
          : `'ebook'`
        await client.batch(
          [
            `CREATE TABLE quality_profile_configs_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              instance TEXT NOT NULL DEFAULT 'ebook',
              profile_id INTEGER NOT NULL,
              profile_name TEXT NOT NULL,
              enabled INTEGER NOT NULL DEFAULT 1,
              order_index INTEGER NOT NULL,
              created_at INTEGER NOT NULL DEFAULT (unixepoch()),
              updated_at INTEGER NOT NULL DEFAULT (unixepoch())
            )`,
            `INSERT INTO quality_profile_configs_new (id, instance, profile_id, profile_name, enabled, order_index, created_at, updated_at)
             SELECT id, ${instanceSelect}, profile_id, profile_name, enabled, order_index, created_at, updated_at
             FROM quality_profile_configs`,
            `DROP TABLE quality_profile_configs`,
            `ALTER TABLE quality_profile_configs_new RENAME TO quality_profile_configs`,
            `CREATE UNIQUE INDEX IF NOT EXISTS quality_profile_configs_instance_profile_id_unique ON quality_profile_configs (instance, profile_id)`,
          ],
          'write'
        )
        logger.info(
          '[DB Migration] Migrated quality_profile_configs to composite unique index (instance, profile_id)'
        )
      }
    }

    // 4. Migrate `library_books` to composite unique index (instance, foreign_book_id)
    const lbInfo = await client.execute(`PRAGMA table_info('library_books')`)
    if (lbInfo.rows.length > 0) {
      const lbIndexes = await client.execute(
        `PRAGMA index_list('library_books')`
      )
      const hasCompositeIndex = lbIndexes.rows.some(
        (row: Row) =>
          String(row.name) === 'library_books_instance_foreign_book_id_unique'
      )
      const hasLegacyUnique = lbIndexes.rows.some(
        (row: Row) =>
          Number(row.unique) === 1 &&
          String(row.name) !== 'library_books_instance_foreign_book_id_unique'
      )
      const hasInstanceCol = lbInfo.rows.some(
        (row: Row) => String(row.name) === 'instance'
      )

      if (!hasCompositeIndex || hasLegacyUnique || !hasInstanceCol) {
        const instanceSelect = hasInstanceCol
          ? `COALESCE(instance, 'ebook')`
          : `'ebook'`
        await client.batch(
          [
            `CREATE TABLE library_books_new (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              instance TEXT NOT NULL DEFAULT 'ebook',
              foreign_book_id TEXT NOT NULL,
              status TEXT NOT NULL,
              bookshelf_id INTEGER,
              title TEXT NOT NULL DEFAULT '',
              author_name TEXT NOT NULL DEFAULT ''
            )`,
            `INSERT INTO library_books_new (id, instance, foreign_book_id, status, bookshelf_id, title, author_name)
             SELECT id, ${instanceSelect}, foreign_book_id, status, bookshelf_id, COALESCE(title, ''), COALESCE(author_name, '')
             FROM library_books`,
            `DROP TABLE library_books`,
            `ALTER TABLE library_books_new RENAME TO library_books`,
            `CREATE UNIQUE INDEX IF NOT EXISTS library_books_instance_foreign_book_id_unique ON library_books (instance, foreign_book_id)`,
          ],
          'write'
        )
        logger.info(
          '[DB Migration] Migrated library_books to composite unique index (instance, foreign_book_id)'
        )
      }
    }

    // 5. Reclassify legacy audio-profile requests from 'ebook' to 'audiobook'
    if (qpInfo.rows.length > 0 && requestsInfo.rows.length > 0) {
      const qpRows = await client.execute(
        `SELECT instance, profile_id, profile_name FROM quality_profile_configs`
      )
      for (const row of qpRows.rows) {
        const rowInstance = String(row.instance || 'ebook')
        const profileName = String(row.profile_name || '')
        const profileId = Number(row.profile_id)

        if (rowInstance === 'ebook' && isAudioProfileName(profileName) && Number.isFinite(profileId)) {
          const updateRes = await client.execute({
            sql: `UPDATE requests SET instance = 'audiobook' WHERE instance = 'ebook' AND quality_profile_id = ?`,
            args: [profileId],
          })
          if (updateRes.rowsAffected > 0) {
            logger.info(
              '[DB Migration] Reclassified legacy audio-profile requests to audiobook instance',
              {
                profileId,
                profileName,
                migratedRequests: updateRes.rowsAffected,
              }
            )
          }
        }
      }
    }
  } catch (error) {
    logger.error('[DB Migration] Failed to ensure dual-instance schema', {
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

/**
 * Idempotently upgrades existing SQLite databases to support dual Readarr instances.
 * Safe to invoke multiple times concurrently; executes once per process.
 */
export async function ensureDualInstanceSchema(): Promise<void> {
  if (!globalForSchema.__mimirr_dual_schema_promise) {
    globalForSchema.__mimirr_dual_schema_promise = runDualInstanceMigration()
  }
  return globalForSchema.__mimirr_dual_schema_promise
}

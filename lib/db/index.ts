import { drizzle } from 'drizzle-orm/libsql'
import { createClient, type Client } from '@libsql/client'
import type { LibSQLDatabase } from 'drizzle-orm/libsql'
import * as schema from './schema'
import { logger } from '@/lib/utils/logger'

// Next.js HMR Database Connection Cache
// In development, Next.js clears the module cache on every reload, which can lead to
// database connection exhaustion and memory leaks. We cache the connection on globalThis.
const globalForDb = globalThis as unknown as {
  sqlite: LibSQLDatabase<typeof schema> | undefined
  libsqlClient: Client | undefined
}

function getOrCreateClient(): Client {
  if (globalForDb.libsqlClient) {
    return globalForDb.libsqlClient
  }

  // Read DATABASE_URL at RUNTIME, not at module load
  const databaseUrl = process.env.DATABASE_URL || 'file:./config/db.sqlite'
  const client = createClient({
    url: databaseUrl,
  })

  if (process.env.NODE_ENV !== 'production') {
    globalForDb.libsqlClient = client
  }

  logger.info('[DB] Database connection initialized', { databaseUrl })
  return client
}

export const libsqlClient = getOrCreateClient()

// Initialize database connection
function initializeDb(): LibSQLDatabase<typeof schema> {
  return drizzle(libsqlClient, { schema })
}

// Export the active database connection
export const db = globalForDb.sqlite ?? initializeDb()

// In development, preserve the database connection across HMR reloads
if (process.env.NODE_ENV !== 'production') {
  globalForDb.sqlite = db
}

// Export schema for use in application
export * from './schema'

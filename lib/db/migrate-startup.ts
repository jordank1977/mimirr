import * as fs from 'fs'
import * as path from 'path'
import * as dotenv from 'dotenv'
import { createClient } from '@libsql/client'
import { runAllStartupMigrations } from './schema-migrations'

dotenv.config({ path: '.env.local' })
dotenv.config()

function getDatabaseUrl(): string {
  return process.env.DATABASE_URL || 'file:./config/db.sqlite'
}

async function main(): Promise<void> {
  const databaseUrl = getDatabaseUrl()

  if (databaseUrl.startsWith('file:')) {
    const filePath = databaseUrl.slice('file:'.length)
    if (filePath && filePath !== ':memory:') {
      const dir = path.dirname(filePath)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }
    }
  }

  const client = createClient({ url: databaseUrl })

  try {
    await runAllStartupMigrations(client)
    process.stdout.write('[DB Migration] Database schema is up to date.\n')
  } finally {
    client.close()
  }
}

main().catch((error) => {
  process.stderr.write(
    `[DB Migration] Startup schema migration failed: ${
      error instanceof Error ? error.message : String(error)
    }\n`
  )
  process.exit(1)
})

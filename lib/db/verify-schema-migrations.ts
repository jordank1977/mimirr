import * as assert from 'assert'
import * as fs from 'fs'
import * as path from 'path'
import { createClient, type Client } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import { pushSQLiteSchema } from 'drizzle-kit/api'
import * as schema from './schema'
import { runAllStartupMigrations, type MigrationLogger } from './schema-migrations'

const silentLogger: MigrationLogger = {
  info: () => {},
  error: (msg, meta) => {
    const suffix = meta ? ` ${JSON.stringify(meta)}` : ''
    process.stderr.write(`${msg}${suffix}\n`)
  },
}

async function assertZeroDrizzleDiff(client: Client, label: string): Promise<void> {
  const db = drizzle(client, { schema })
  const diff = await pushSQLiteSchema(schema, db)
  assert.strictEqual(
    diff.statementsToExecute.length,
    0,
    `${label}: expected 0 Drizzle diff statements, got: ${JSON.stringify(diff.statementsToExecute)}`
  )
  assert.strictEqual(
    diff.hasDataLoss,
    false,
    `${label}: expected hasDataLoss === false`
  )
}

function verifyStaticEntrypointAndIsolation(): void {
  const root = process.cwd()

  // 1. Docker entrypoint must use LF line endings and invoke migrate-startup.ts (never drizzle-kit push)
  const entrypointPath = path.join(root, 'scripts', 'docker-entrypoint.sh')
  const entrypointBuf = fs.readFileSync(entrypointPath)
  assert.strictEqual(
    entrypointBuf.includes(13),
    false,
    'scripts/docker-entrypoint.sh must use strictly LF (\\n) line endings, not CRLF'
  )
  const entrypointText = entrypointBuf.toString('utf8')
  assert.strictEqual(
    entrypointText.includes('drizzle-kit push'),
    false,
    'scripts/docker-entrypoint.sh must never run drizzle-kit push'
  )
  assert.strictEqual(
    entrypointText.includes('lib/db/migrate-startup.ts'),
    true,
    'scripts/docker-entrypoint.sh must invoke lib/db/migrate-startup.ts'
  )

  // 2. Docker runner stage copies /app/lib/db and /app/node_modules without tsconfig.json or /app/lib/utils/
  const aliasPattern = /(?:from|import)\s*\(?\s*['"]@\//
  for (const relPath of [
    path.join('lib', 'db', 'migrate-startup.ts'),
    path.join('lib', 'db', 'schema-migrations.ts'),
  ]) {
    const content = fs.readFileSync(path.join(root, relPath), 'utf8')
    assert.strictEqual(
      aliasPattern.test(content),
      false,
      `${relPath} must not use @/* path aliases (excluded from Docker runner stage)`
    )
  }

  process.stdout.write('[Schema Sensor] PASS Static entrypoint & Docker runner isolation checks\n')
}

async function verifyFreshDatabaseParity(): Promise<void> {
  const client = createClient({ url: ':memory:' })
  try {
    await runAllStartupMigrations(client, silentLogger)

    const tables = await client.execute(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`
    )
    assert.strictEqual(
      tables.rows.length,
      11,
      `Expected 11 tables on fresh DB, found ${tables.rows.length}`
    )

    await client.execute(
      `INSERT INTO users (id, username, email, password_hash, role) VALUES (1, 'admin', 'admin@example.com', 'hash', 'admin')`
    )
    await client.execute(
      `INSERT INTO settings (key, value, category, updated_by) VALUES ('bookshelf_url', '"http://localhost"', 'bookshelf', 1)`
    )
    await client.execute(
      `INSERT INTO requests (user_id, book_id, quality_profile_id, processed_by) VALUES (1, 'work:1', 1, 1)`
    )
    await client.execute(
      `INSERT INTO sessions (token, user_id, expires_at) VALUES ('tok_1', 1, 9999999999)`
    )

    await assertZeroDrizzleDiff(client, 'Check 1 (Fresh DB)')
    process.stdout.write('[Schema Sensor] PASS Check 1: Fresh DB parity (0 Drizzle diff)\n')
  } finally {
    client.close()
  }
}

async function verifyLegacyBaseUpgrade(): Promise<void> {
  const client = createClient({ url: ':memory:' })
  try {
    const migrationSql = fs
      .readFileSync(
        path.join(process.cwd(), 'lib', 'db', 'migrations', '0000_foamy_loners.sql'),
        'utf8'
      )
      .split('--> statement-breakpoint')

    for (const stmt of migrationSql) {
      if (stmt.trim()) {
        await client.execute(stmt)
      }
    }

    await client.execute(
      `INSERT INTO users (id, username, email, password_hash, role) VALUES (1, 'admin', 'admin@example.com', 'hash', 'admin')`
    )
    await client.execute(
      `INSERT INTO settings (key, value, category, updated_by) VALUES ('bookshelf_url', '"http://localhost"', 'bookshelf', 1)`
    )
    await client.execute(
      `INSERT INTO quality_profile_configs (profile_id, profile_name, enabled, order_index) VALUES (1, 'eBook Standard', 1, 0), (2, 'Spoken Audiobooks', 1, 1)`
    )
    await client.execute(
      `INSERT INTO library_books (foreign_book_id, status, bookshelf_id, title, author_name) VALUES ('fb-1', 'available', 10, 'Test Book', 'Test Author')`
    )
    await client.execute(
      `INSERT INTO requests (user_id, book_id, quality_profile_id, processed_by) VALUES (1, 'work:1', 1, 1), (1, 'work:2', 2, 1)`
    )

    await runAllStartupMigrations(client, silentLogger)

    const usersCount = await client.execute(`SELECT count(*) AS n FROM users`)
    const settingsCount = await client.execute(`SELECT count(*) AS n FROM settings`)
    const qpCount = await client.execute(`SELECT count(*) AS n FROM quality_profile_configs`)
    const lbCount = await client.execute(`SELECT count(*) AS n FROM library_books`)
    const reqRows = await client.execute(
      `SELECT book_id, instance FROM requests ORDER BY book_id`
    )

    assert.strictEqual(Number(usersCount.rows[0].n), 1, 'Legacy users must be preserved')
    assert.strictEqual(Number(settingsCount.rows[0].n), 1, 'Legacy settings must be preserved')
    assert.strictEqual(Number(qpCount.rows[0].n), 2, 'Legacy quality profiles must be preserved')
    assert.strictEqual(Number(lbCount.rows[0].n), 1, 'Legacy library books must be preserved')
    assert.strictEqual(reqRows.rows.length, 2, 'Legacy requests must be preserved')
    assert.strictEqual(String(reqRows.rows[0].instance), 'ebook')
    assert.strictEqual(String(reqRows.rows[1].instance), 'audiobook')

    await assertZeroDrizzleDiff(client, 'Check 2 (Legacy 0000_foamy_loners.sql upgrade)')
    process.stdout.write('[Schema Sensor] PASS Check 2: Legacy upgrade & zero data loss\n')
  } finally {
    client.close()
  }
}

async function verifyDualInstanceToKindleAndIdempotency(): Promise<void> {
  const client = createClient({ url: ':memory:' })
  try {
    const migrationSql = fs
      .readFileSync(
        path.join(process.cwd(), 'lib', 'db', 'migrations', '0000_foamy_loners.sql'),
        'utf8'
      )
      .split('--> statement-breakpoint')

    for (const stmt of migrationSql) {
      if (stmt.trim()) {
        await client.execute(stmt)
      }
    }

    // Simulate legacy pre-Kindle dual-instance production DB
    await client.execute(`ALTER TABLE requests ADD COLUMN instance TEXT NOT NULL DEFAULT 'ebook'`)
    await client.execute(`ALTER TABLE sync_jobs ADD COLUMN instance TEXT NOT NULL DEFAULT 'ebook'`)
    await client.execute(`DROP TABLE quality_profile_configs`)
    await client.execute(`CREATE TABLE quality_profile_configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instance TEXT NOT NULL DEFAULT 'ebook',
      profile_id INTEGER NOT NULL,
      profile_name TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      order_index INTEGER NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    )`)
    await client.execute(
      `CREATE UNIQUE INDEX quality_profile_configs_instance_profile_id_unique ON quality_profile_configs (instance, profile_id)`
    )
    await client.execute(`DROP TABLE library_books`)
    await client.execute(`CREATE TABLE library_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instance TEXT NOT NULL DEFAULT 'ebook',
      foreign_book_id TEXT NOT NULL,
      status TEXT NOT NULL,
      bookshelf_id INTEGER,
      title TEXT NOT NULL DEFAULT '',
      author_name TEXT NOT NULL DEFAULT ''
    )`)
    await client.execute(
      `CREATE UNIQUE INDEX library_books_instance_foreign_book_id_unique ON library_books (instance, foreign_book_id)`
    )

    await client.execute(
      `INSERT INTO users (id, username, email, password_hash, role) VALUES (1, 'admin', 'admin@example.com', 'hash', 'admin')`
    )
    await client.execute(
      `INSERT INTO settings (key, value, category, updated_by) VALUES ('bookshelf_url', '"http://localhost"', 'bookshelf', 1)`
    )
    await client.execute(
      `INSERT INTO requests (user_id, book_id, quality_profile_id, processed_by, instance) VALUES (1, 'work:10', 1, 1, 'ebook')`
    )

    await runAllStartupMigrations(client, silentLogger)

    const usersCount = await client.execute(`SELECT count(*) AS n FROM users`)
    const reqRows = await client.execute(
      `SELECT id, send_to_kindle, kindle_delivery_status, kindle_attempts FROM requests`
    )
    assert.strictEqual(Number(usersCount.rows[0].n), 1, 'Dual-instance users must be preserved')
    assert.strictEqual(reqRows.rows.length, 1, 'Dual-instance requests must be preserved')
    assert.strictEqual(Number(reqRows.rows[0].send_to_kindle), 0)
    assert.strictEqual(String(reqRows.rows[0].kindle_delivery_status), 'none')
    assert.strictEqual(Number(reqRows.rows[0].kindle_attempts), 0)

    // Verify cold-boot recovery resets interrupted 'processing' deliveries to 'pending'
    await client.execute(
      `UPDATE requests SET kindle_delivery_status = 'processing' WHERE id = ?`,
      [Number(reqRows.rows[0].id)]
    )
    await runAllStartupMigrations(client, silentLogger)
    const recovered = await client.execute(`SELECT kindle_delivery_status FROM requests`)
    assert.strictEqual(String(recovered.rows[0].kindle_delivery_status), 'pending')

    await assertZeroDrizzleDiff(client, 'Check 3 (Dual-instance -> Kindle + Idempotency)')
    process.stdout.write('[Schema Sensor] PASS Check 3: Dual-instance -> Kindle, cold-boot recovery & idempotency\n')
  } finally {
    client.close()
  }
}

async function verifyAutoApproveUpgradeAndIdempotency(): Promise<void> {
  const client = createClient({ url: ':memory:' })
  try {
    // Bootstrap full schema then recreate `users` without `auto_approve` to simulate pre-feature production DB
    await runAllStartupMigrations(client, silentLogger)
    await client.execute(`DROP TABLE users`)
    await client.execute(`CREATE TABLE users (
      id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      username text NOT NULL,
      email text NOT NULL,
      password_hash text NOT NULL,
      display_name text,
      avatar text,
      role text DEFAULT 'user' NOT NULL,
      created_at integer DEFAULT (unixepoch()) NOT NULL,
      updated_at integer DEFAULT (unixepoch()) NOT NULL,
      last_login_at integer,
      kindle_email text,
      auto_send_to_kindle integer DEFAULT false NOT NULL
    )`)
    await client.execute(`CREATE UNIQUE INDEX users_username_unique ON users (username)`)
    await client.execute(`CREATE UNIQUE INDEX users_email_unique ON users (email)`)

    await client.execute(
      `INSERT INTO users (id, username, email, password_hash, role) VALUES (1, 'admin', 'admin@example.com', 'hash', 'admin'), (2, 'reader', 'reader@example.com', 'hash', 'user')`
    )

    await runAllStartupMigrations(client, silentLogger)

    const initialRows = await client.execute(
      `SELECT id, auto_approve FROM users ORDER BY id`
    )
    assert.strictEqual(initialRows.rows.length, 2, 'Existing users must be preserved')
    assert.strictEqual(Number(initialRows.rows[0].auto_approve), 0, 'Admin must default to auto_approve = 0')
    assert.strictEqual(Number(initialRows.rows[1].auto_approve), 0, 'User must default to auto_approve = 0')

    // Enable auto_approve for user 2 and confirm subsequent startup migrations preserve it
    await client.execute(`UPDATE users SET auto_approve = 1 WHERE id = 2`)
    await runAllStartupMigrations(client, silentLogger)

    const afterToggleRows = await client.execute(
      `SELECT id, auto_approve FROM users ORDER BY id`
    )
    assert.strictEqual(Number(afterToggleRows.rows[0].auto_approve), 0, 'Untoggled admin must remain 0')
    assert.strictEqual(Number(afterToggleRows.rows[1].auto_approve), 1, 'Toggled user must remain 1')

    await assertZeroDrizzleDiff(client, 'Check 4 (Auto-Approve upgrade & idempotency)')
    process.stdout.write('[Schema Sensor] PASS Check 4: Auto-Approve upgrade & idempotency\n')
  } finally {
    client.close()
  }
}

async function main(): Promise<void> {
  verifyStaticEntrypointAndIsolation()
  await verifyFreshDatabaseParity()
  await verifyLegacyBaseUpgrade()
  await verifyDualInstanceToKindleAndIdempotency()
  await verifyAutoApproveUpgradeAndIdempotency()
  process.stdout.write('[Schema Sensor] ALL CHECKS PASSED\n')
}

main().catch((error) => {
  process.stderr.write(
    `[Schema Sensor] FAILED: ${
      error instanceof Error ? error.stack || error.message : String(error)
    }\n`
  )
  process.exit(1)
})

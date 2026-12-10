---
name: feedback-drizzle-sqlite-push
description: Never run drizzle-kit push --force in Docker startup; upstream falsy-default and FK bugs truncate tables.
metadata:
  type: feedback
---

Observed 2026-12-07 on `drizzle-kit@0.31.10`: running `npx drizzle-kit push --config=drizzle.config.ts --force` in `scripts/docker-entrypoint.sh` caused data loss and crash-looping (`SQLITE_CONSTRAINT_FOREIGNKEY`):

1. **Falsy-default truncation (`sqlitePushUtils.ts`)**: `drizzle-kit` checks `statement.column.notNull && !statement.column.default`. Because `false` and `0` are falsy in JavaScript, adding `NOT NULL` columns with `.default(false)` or `.default(0)` (e.g., `send_to_kindle`, `kindle_attempts`, `auto_send_to_kindle`) causes `drizzle-kit` to emit `delete from <table>;` before `ALTER TABLE ... ADD`, which `--force` auto-approves.
2. **Broken transaction guard (`sqlitePush`)**: `isNotD1 ?? await db.run("begin")` short-circuits (`true ?? ...`), so statements run outside a transaction. When `delete from users;` is blocked by `settings.updated_by` (`ON DELETE NO ACTION`), earlier `delete from requests;` statements have already committed.
3. **Duplicate index on `recreate_table`**: Any minor SQLite metadata mismatch (such as `DEFAULT 0` vs `DEFAULT false`, or `INTEGER PRIMARY KEY AUTOINCREMENT` without `NOT NULL`) triggers `recreate_table`, which emits duplicate `CREATE UNIQUE INDEX` statements and fails.

**Why:**
Automated container startups must never run interactive/heuristic `drizzle-kit push --force` against a production SQLite database.

**How to apply:**
- `scripts/docker-entrypoint.sh` executes `./node_modules/.bin/tsx lib/db/migrate-startup.ts` instead of `drizzle-kit push --force`.
- Keep all startup DDL in `lib/db/schema-migrations.ts` (zero `@/*` path aliases, since `Dockerfile` `runner` only copies `/app/lib/db`, `/app/scripts/docker-entrypoint.sh`, and `/app/node_modules`).
- When modifying `lib/db/schema.ts`, update both `BASE_SCHEMA_STATEMENTS` and an idempotent upgrade function in `lib/db/schema-migrations.ts` using Drizzle's exact SQL literal syntax (`false`/`true`, `integer PRIMARY KEY AUTOINCREMENT NOT NULL`), then run `node --import tsx lib/db/verify-schema-migrations.ts` (sandboxed) to prove zero Drizzle drift and zero data loss.
- Also invoke any new idempotent upgrade function from `instrumentation.ts` (`register()`) so local `npm run dev` databases upgrade automatically alongside Docker container startup (`lib/db/migrate-startup.ts`).
- Preserve Bookshelf/Readarr (`rreading-glasses`) as the authoritative source of truth for library book state, IDs, quality profiles, and metadata; Mimirr's SQLite stores only Mimirr-owned user/request attribution and settings.

Related: [[reference-bookshelf-api]], [[reference-kindle-delivery]], [[system-rules]].

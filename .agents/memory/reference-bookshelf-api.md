---
name: reference-bookshelf-api
description: Bookshelf (Readarr) API integration patterns, test instance configuration, 404 self-healing, and direct book additions.
metadata:
  type: reference
---

# Bookshelf (Readarr) Integration

Pointers and architecture rules for communicating with Bookshelf (formerly Readarr).

## Core Integration Points
* **Local Read-Only Source Reference (Added 2026-11-27)**: A read-only, research-only copy of the official Bookshelf (Readarr) codebase lives at `.agents-dev/research/bookshelf/` (gitignored via `.agents-dev/`). Key reference paths: `src/Readarr.Api.V1/` (API controllers, resources, validators), `src/NzbDrone.Core/` (domain services, import/rename/monitoring logic), `frontend/` (UI API payload conventions), and `schemas/`. Never modify files in this directory.
* **Test Stack**: A dedicated Bookshelf testing stack runs locally/on LAN for verifying Mimirr integrations. The base URL and API key are configured in `.env.local`.
* **Timeout Requirement**: Every backend `fetch()` request to Bookshelf must include an `AbortController` with an ~8-second timeout to prevent request hanging. Note: `fetchWithTimeout` in `lib/services/bookshelf/api.ts` defaults to `60000ms` and overwrites `options.signal`, so strict ~8s helpers (such as `BooksAPI.getBookFiles`) manage their own `8_000ms` `AbortController` directly.
* **Singleton Services**: Background sync services (such as `SyncService` in `instrumentation.ts`) must use `globalThis` guards to prevent duplicate interval execution across Next.js reloads.

## Direct Import & Addition Mechanics
* **Native Book-First Flow (`POST /api/v1/book`)**:
  * Added books use Readarr's native Book-First endpoint (`POST /api/v1/book`) matching the UI's `getNewBook.js`.
  * **AddOptions Trap**: Readarr's `AddAuthorService` unmonitors authors if `AddOptions.Monitor == MonitorTypes.None`. To monitor *only* the added book, `author.addOptions.monitor` must be deleted/omitted, passing `author.addOptions.booksToMonitor = [foreignBookId]`. Readarr's `BookMonitoredService` then monitors only that book.
  * **Edition Invariant**: Readarr's `AddBookService` executes `.Single(x => x.Monitored)` on `editions`, which throws `InvalidOperationException` if not strictly 1 edition is monitored.
  * **Existing Book Guard**: If `candidate.id > 0` or the book already exists in Readarr's DB, never call `POST /api/v1/book` (avoids SQLite `UNIQUE constraint failed: Editions.ForeignEditionId`); instead call `PUT /api/v1/book/monitor`.
  * **No Author-First Fallback**: If the book cannot be found or added, Mimirr marks the request as `status: 'error'` with descriptive notes rather than falling back to author addition or catalogue polling loops.
* **404 Self-Healing**:
  * `checkBookInLibrary` in `lib/services/bookshelf/books.ts` intercepts 404 responses from Bookshelf.
  * When a book is deleted directly in Bookshelf, `SyncService.reconcileWithReadarr` and `RequestService.syncReadarrLibrary` prune the stale ID from Mimirr's local `libraryBooks` database.
* **Metadata & Cover Authority**:
  * Bookshelf is the single source of truth for metadata and covers; Mimirr never runs independent third-party scraping.
  * Missing covers (`remoteUrl: "null"` or 404 on `/MediaCover`) render the Warm Literary cloth-bound typographic cover fallback by design.
* **Headless Background Polling**:
  * `RequestService.targetPollActiveRequests` executes autonomously in `instrumentation.ts` (2-min interval) and `SyncService.runBackgroundSync` (15-min interval) so `BookSearch` commands are dispatched without active browser sessions.
* **System Entries (`system_sync` ghost requests, 2026-12-26)**:
  * `SyncService.reconcileWithReadarr` creates a System entry for every Bookshelf book that has files **or** is monitored and has no Mimirr request (books added in Bookshelf directly, auto-monitored new author books, import lists). Both import and purge use `resolveBookshelfStatus()` in `sync.service.ts`.
  * Scorched Earth purge deletes a System entry only when Bookshelf neither has files nor monitors the book. Never purge on "no files" alone: that re-creates the entry next cycle (15-min flip-flop, fixed 2026-12-26).
  * `targetPollActiveRequests` skips System entries (no Mimirr `BookSearch`, no admin `request_error` alerts); the 15-min sync refreshes their `processing`/`unreleased`/`available` status and clears stale `MIMIRR_SEARCHING` notes.
  * Self-test: `npx tsx .agents-dev/scripts/sync-system-entry-selftest.ts` (in-memory DB + mocked Bookshelf fetch).

## Dual-Instance Architecture (`ebook` & `audiobook`, 2026-11-21)
* **Instance Separation**: Mimirr supports two independent Bookshelf instances (`ebook` at `/settings/bookshelf` using `bookshelf_url`/`bookshelf_api_key`, and `audiobook` at `/settings/bookshelf-audiobooks` using `bookshelf_audiobooks_url`/`bookshelf_audiobooks_api_key`) managed via `lib/services/bookshelf/instance-config.ts`.
* **Unified User UX**: `/book/[id]` merges enabled quality profiles from all configured instances keyed by `${instance}:${profileId}` to prevent overlapping numeric ID collisions across stacks.
* **Schema & Startup Migration**: `requests`, `sync_jobs`, `quality_profile_configs`, and `library_books` are scoped by `instance`. Idempotent startup migration (`lib/db/ensure-dual-instance-schema.ts`, called from `instrumentation.ts` and lazily on config access) rebuilds composite unique indexes `(instance, profile_id)` and `(instance, foreign_book_id)` and reclassifies legacy audio-profile requests.
* **Cross-Instance Collision Guards & Re-Homing**: Integer `bookshelfId` values can collide across split instances. `checkBookInLibrary`, `getAuthorBookStatus`, `RequestService.targetPollActiveRequests`, and `SyncService.reconcileWithReadarr` verify `foreignBookId` on ID matches and re-home moved requests to the opposite instance instead of hard-purging them.
* **API Keys Encrypted at Rest (2026-12-26)**: `bookshelf_api_key` and `bookshelf_audiobooks_api_key` use AES-256-GCM (`lib/crypto.ts`, key file `config/encryption.key`). Read only through `getInstanceConfig` (decrypts; plain legacy values still work; undecryptable values become empty and log one warning). Write only through `POST /api/settings/bookshelf` (`encrypt()`). `encryptLegacyBookshelfApiKeys()` runs from `instrumentation.ts` on every start and logs `Encrypted N legacy Bookshelf API keys` only when it upgrades rows.
  * ⚠ **Rollback**: older images send the encrypted text as the key and get HTTP 401; re-enter both keys under **Settings → Bookshelf**.
  * ⚠ **Key file travels with the DB**: a `db.sqlite` copy without `config/encryption.key` (e.g. `pull-prod-db.ps1`) shows both instances as not configured. Copy the key file too or re-enter the keys locally.
  * Self-test: `npx tsx .agents-dev/scripts/bookshelf-key-encryption-selftest.ts` (in-memory DB + temp key file).

## Bookshelf API v1 Maintenance Gotchas (Verified 2026-11-27)
* **Unfiltered `/api/v1/bookfile` returns HTTP 500**: Always pass `?authorId=<id>`, `?bookId=<id>`, or `?unmapped=true`.
* **Relinking Existing On-Disk BookFiles**: `PUT /api/v1/bookfile/{id}` ignores `bookId` changes (no-op), and `DELETE /api/v1/bookfile/{id}` deletes the physical file from disk. To safely re-link an on-disk file to another book without deleting it, dispatch `POST /api/v1/command` with `{ name: "ManualImport", importMode: "move", replaceExistingFiles: true, files: [{ path, authorId, bookId, foreignEditionId, quality, indexerFlags, disableReleaseSwitching: true }] }`.
* **Same-Folder Multi-Part Renames**: Bulk `RenameAuthor` / `RenameFiles` fails on off-by-one downward track shifts (e.g., `(10).mp3` → `(9).mp3`) due to alphabetical collision. Resolve by invoking `POST /api/v1/command` `{ name: "RenameFiles", authorId, files: [bookFileId] }` one file at a time in ascending numeric order into the vacant slot.
* **Bookshelf UI `PUT /api/v1/book/:id` `ArgumentNullException`**: Bookshelf `v0.4.21.182` throws `EditionResourceMapper.ToModel(null)` if a book edit is saved before editions load; Mimirr's `setBookMonitored` avoids this by preferring `PUT /api/v1/book/monitor` and always populating `editions` on fallback.
* **No HTTP File-Download Endpoint (Verified 2026-12-06)**: `BookFileController` (`GET /api/v1/bookfile?bookId=<id>`) returns JSON metadata (`path`, `size`, `quality`) only — Bookshelf has no endpoint to stream eBook bytes over HTTP (only `MediaCover` and log files). Reading book files requires a `:ro` filesystem mount + path prefix mapping; supported text extensions in `MediaFileExtensions.cs` are `.epub`, `.kepub`, `.mobi`, `.azw3`, and `.pdf`.

Related: [[reference-metadata-routing]], [[feedback-git-safety]].

---
name: reference-bookshelf-api
description: Bookshelf (Readarr) API integration patterns, test instance configuration, 404 self-healing, and direct book additions.
metadata:
  type: reference
---

# Bookshelf (Readarr) Integration

Pointers and architecture rules for communicating with Bookshelf (formerly Readarr).

## Core Integration Points
* **Test Stack**: A dedicated Bookshelf testing stack runs locally/on LAN for verifying Mimirr integrations. The base URL and API key are configured in `.env.local`.
* **Timeout Requirement**: Every backend `fetch()` request to Bookshelf must include an `AbortController` with an ~8-second timeout to prevent request hanging.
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
  * Missing covers (`remoteUrl: "null"` or 404 on `/MediaCover`) render the `📚` placeholder by design.
* **Headless Background Polling**:
  * `RequestService.targetPollActiveRequests` executes autonomously in `instrumentation.ts` (2-min interval) and `SyncService.runBackgroundSync` (15-min interval) so `BookSearch` commands are dispatched without active browser sessions.

Related: [[reference-metadata-routing]], [[feedback-git-safety]].

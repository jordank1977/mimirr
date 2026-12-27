---
name: reference-metadata-routing
description: Search ID prefix routing, foreignBookId cache matching, and metadata validation mechanics.
metadata:
  type: reference
---

# Metadata & Search Routing

Architectural patterns for search queries and external book metadata handling.

## Search ID Prefixes
* **Prefix Preservation**:
  * In `lib/services/readarr.service.ts`, colons in ID search prefixes (`work:`, `edition:`, `author:`, etc.) must be preserved directly and never percent-encoded.
  * Percent-encoding colon delimiters breaks upstream Bookshelf search routing for foreign IDs.

## Cache Integrity & Matching
* **Strict Foreign ID Matching**:
  * In `lib/services/book.service.ts` (`getBookById`), avoid blind index selection (e.g. `books[0]`).
  * Enforce strict `foreignBookId` equality to prevent numeric ID cache poisoning across overlapping foreign edition identifiers.
* **Cache Tolerance**:
  * `isCacheValid` is calibrated to tolerate missing optional publisher metadata to avoid unnecessary repeated lookups for established records.

## Request & Details State Resolution
* **Dual-ID Request Matching**:
  * In `app/api/books/[id]/route.ts`, candidate IDs (`id`, `book.foreignBookId`, `foreignId`) match against both `requests.bookId` and `requests.foreignBookId`.
  * Multi-User / Admin Resolution: Check current user's request first, falling back to any active system request so admins on `/requests/all` see the true request state instead of a blank `Unowned` card.
* **Bookshelf Library Match**:
  * Pass `book.foreignBookId || id` to `BookshelfService.checkBookInLibrary`, with local `libraryBooks` SQLite table fallback.

## Discover Data Sources (2026-12-26)
* **Catalog Caching (`SyncService.reconcileWithReadarr`)**:
  * Bulk `GET /api/v1/book` returns all author books in Bookshelf, including unmonitored catalog books (`resolveBookshelfStatus(book) === null`) with `genres`, `ratings.value`, `releaseDate`, `pageCount`, and `images` (note: bulk `overview` is empty in Bookshelf's `BookResourceMapper.ToResource`).
  * Each sync upserts unmonitored catalog rows into `book_cache` in batches of 100 (`COALESCE` on conflict so existing deep-synced or search-hydrated `description`, `publisher`, and `isbn13` are never overwritten) without creating `library_books` rows or `system_sync` requests.
* **Personalized Shelves (`lib/services/recommendation.service.ts`, `GET /api/discover/personalized`)**:
  * **Popular in your library**: Household non-`system_sync` requests over the last 180 days (excluding books this reader requested), ranked by distinct reader count then genre/author (`authorWeight × 5`)/rating fit, padded up to 10 from top-scored local candidates. Zero-request readers receive household-popular books via `getHouseholdPopularBooks()`.
  * **New and upcoming**: Candidate `book_cache` titles dated from 6 months back to 6 months ahead, ranked by fit score then release date (up to 10).
  * **Authors you might like**: Cached authors with `>= 2` specific-genre books (`>= 50%` specific ratio, `avgMatchScore >= 10.0`), excluding authors this reader already requested, using each author's highest-scoring candidate book cover as `imageUrl` (up to 10).
  * **Refresh Rule & Removed Stubs**: `GET /api/discover/personalized` refreshes `user_preferences` in the background when `updatedAt` is older than 12 hours. Unused stub endpoints `GET /api/discover/popular` and `GET /api/discover/new-releases` (and `BookService.getPopularBooks` / `getNewReleases`) were removed.
  * Self-test: `npx tsx .agents-dev/scripts/discover-shelves-selftest.ts`.

Related: [[reference-bookshelf-api]].

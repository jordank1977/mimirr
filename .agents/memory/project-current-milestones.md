---
name: project-current-milestones
description: Active development milestones, completed features, and next session targets.
metadata:
  type: project
---

# Project Milestones & Current State

Updated: 2026-12-07

## Current Verified State
* **General Settings Form Decoupling, Structured API Error Logging & Kindle Tutorial Update (2026-12-07)**: Made `username`/`email` optional on `PATCH /api/user/profile`, decoupled **Save Changes** and **Save Kindle Settings** forms on `/settings/general`, added `withLogging` `>= 400` response error/Zod validation logging (`5xx` at `error`, `4xx` at `warn`), and updated steps 3–4 of the Kindle setup tutorial.
* **Non-Destructive Startup SQLite Migration Pipeline, Schema Sensor & Production Attribution Recovery (2026-12-07)**: Replaced `drizzle-kit push --force` in `scripts/docker-entrypoint.sh` with `lib/db/migrate-startup.ts` and zero-alias `lib/db/schema-migrations.ts` (`bootstrapBaseSchema`, `applyDualInstanceMigration`, `applyKindleMigration`), added tracked computational sensor `lib/db/verify-schema-migrations.ts` enforcing zero `pushSQLiteSchema` drift, row preservation, LF line endings, and Docker `runner` isolation across `system-rules.md`, `/wrapup`, and `/sanitize-codebase`, and restored all `128` historical user request attributions on production (`admin-user` / `standard-user`) while keeping Bookshelf/Readarr (`rreading-glasses`) as source of truth.
* **Governance Harness & Skills Migration**: Upgraded repository governance harness to align with 2026 Harness Engineering, Anti-Reward Hacking (sensor immutability, no compiler bypasses), and Cognitive Debt guardrails. Fully migrated legacy `.agents/workflows/` to modular Antigravity Workspace Skills in `.agents/skills/` (`/wrapup`, `/sanitize-codebase`, `/setup-agent-governance`) with progressive disclosure, zero startup token bloat, and `.agents-dev/` context/plan indexing in `memory-index.md`.
* **Requests UI Polish & Bookshelf Profile Badges**: Implemented Bookshelf profile badge denotation (Option A) in the top-right header row alongside `RequestStatusBadge` across `/requests` and `/requests/all`. Enabled card click navigation to `/book/[id]` with `e.stopPropagation()` on action buttons. Enforced dual-ID request and library state resolution in `app/api/books/[id]/route.ts` with multi-user / admin active request parity and pre-selected quality profiles on `/book/[id]`.
* **Layered Memory Architecture**: Implemented 7-layer memory architecture, memory index, topic files, and path-scoped rules adapted from Fronc's Claude setup.
* **Book ID Search Routing**: Fixed search prefix colons (`work:`, `edition:`) in `readarr.service.ts` to prevent broken encodings.
* **Cache Self-Healing**: Real-time 404 handling in `bookshelf/books.ts` and automated stale record pruning across `sync.service.ts` and `request.service.ts`.
* **Cleanliness**: Sanitized codebase with 0 PII detected; builds pass cleanly (`npx tsc --noEmit`, `npm run build`).
* **Production State Replication & Cover Audit**: Automated direct container database export via `.agents-dev/scripts/pull-prod-db.ps1`. Verified 100% cover fidelity with Bookshelf.
* **Autonomous Headless Polling**: Integrated `RequestService.targetPollActiveRequests()` into `sync.service.ts` and `instrumentation.ts` so requests are polled and `BookSearch` commands dispatched 24/7 headlessly without requiring open browser sessions.
* **Logging System Overhaul (Phase 1–6 Complete, 2026-10-15)**: Full 6-phase overhaul implemented and verified across `lib/utils/logger.ts`, `instrumentation.ts`, `lib/middleware/logging.middleware.ts`, `app/api/logs/**`, `app/(main)/settings/logs/page.tsx`, and telemetry ingest.
* **Book-First Addition Flow & Audit Hardening (2026-10-18)**: Implemented native Book-First addition flow (`POST /api/v1/book`) matching Readarr UI ("Only This Book", "Monitor New Books: None"), replacing legacy multi-step author addition and polling loops. Applied all audit hardening fixes: strongly-typed property access, error propagation in `searchBooks`, homonym candidate isolation, Readarr `PostValidator` guarantees on addition payloads, sequential approval queuing on `globalThis`, and Discord webhook thumbnail guards.
* **Dual Readarr/Bookshelf Instances & Live Production Audit (Phases 1–13 Complete, 2026-11-27)**: Separated eBooks and Audiobooks into independent Readarr/Bookshelf stacks (`ebook` & `audiobook`) with idempotent SQLite schema migration, unified `${instance}:${profileId}` user profile dropdown, cross-instance `foreignBookId` collision guards, and cross-instance request re-homing (archived in `.agents-dev/plans/archive/plan-dual-readarr-instances.md`). Completed live production audit and API remediation across both stacks (`0` mismatches, `0` unmapped files, `0` legacy `bookinfo.pro` IDs, `0` pending renames).
* **Kindle OPF Cover, Identifier & XML Serialization Hardening (Phases 1–4 Complete, 2026-12-07)**: Hardened `lib/services/kindle/epub-preflight.ts` and `lib/services/kindle/image-compressor.ts` with `serializeOpfTree()` structural whitespace pruning, `xmlns:dc` guard on `<package>`, version-aware EPUB `2.x`/`3.x` cover normalization (`properties="cover-image"` only on EPUB `3.x`, `<meta name="cover">` deduplication), and `MOBI-ASIN`/`ASIN`/`AMAZON` `<dc:identifier>` stripping with `unique-identifier` UUID safeguard (`stripped-asin-identifiers`). Verified via 4/4 `.agents-dev/scripts/scratch.ts` scenarios, `npx tsc --noEmit` (`0` errors), and `npm run build` (`exit 0`); archived in `.agents-dev/plans/archive/plan-kindle-opf-cover-hardening.md`.
* **Send to Kindle Delivery Pipeline (Phases 0–8 Complete, 2026-12-06)**: Implemented automated & on-demand Send to Kindle delivery (`nodemailer`, `jszip`, `fast-xml-parser`, `sharp`, Debian 12 `/opt/mobi-venv`), SQLite `users`/`requests` schema & cold-boot recovery, `:ro` path-jail (`resolveJailedLocalBookPath`), non-destructive pre-flight pipeline (`format-converter`, `epub-preflight` OCF/E999/cover/DRM, `<17.0 MiB` `image-compressor`), paced `globalThis` SMTP queue & `RequestService`/`SyncService` sweeps, Admin `/settings/kindle` diagnostics, and User Kindle profile/request UI. Verified via `npx tsc --noEmit` (`0` errors), `npm run build` (`exit 0`), 5/5 `.agents-dev/scripts/scratch.ts` checks, and Desktop/Laptop/Mobile `/browser` QA (archived in `.agents-dev/plans/archive/plan-send-to-kindle.md`; `.agents/memory/reference-kindle-delivery.md`).

## Active Target Milestone
* **Active Target**: Live E2E verification after deploy (Kindle settings save, error logging, and Terminus OPF cover re-test), followed by Book-First dual-instance verification.
* **Backlog**: Eliminate `SyncService.reconcileWithReadarr` 15-minute monitored file-less ghost flip-flop; verify/encrypt `bookshelf_api_key` and `bookshelf_audiobooks_api_key` at rest (`aes-256-gcm`) across all settings paths; minor UI polish (prevent browser password-manager autofill on `/settings/kindle` SMTP fields, allow clearing disabled Kindle fields, dark-mode alert/pill contrast).

**Why:**
Maintaining a verified milestone baseline allows any agent session to immediately resume work without guessing which features are stable or in-flight.

**How to apply:**
* Always check this file and `active-context.md` before planning new features.
* When a feature completes, update this record and propose the next 2-3 logical targets during `/wrapup`.
* When a major milestone concludes, archive historical milestone files into `archive/` with a link in `archive/README.md`.

Related: [[reference-bookshelf-api]], [[reference-metadata-routing]], [[reference-logging-architecture]].

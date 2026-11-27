---
name: project-current-milestones
description: Active development milestones, completed features, and next session targets.
metadata:
  type: project
---

# Project Milestones & Current State

Updated: 2026-11-27

## Current Verified State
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

## Active Target Milestone
* **Historical Request Attribution Restoration & `SyncService` Ghost Flip-Flop Fix**:
  - Restore original `admin-user`/`lerbs` `user_id` ownership on historical `system_sync` requests matched via `notifications` in production Mimirr DB (from the `bookinfo.pro` → `rreading-glasses` migration).
  - Fix the 15-minute monitored file-less ghost add/delete oscillation in `SyncService.reconcileWithReadarr` (Step 2 Scorched Earth Purge vs. Step 4 Ghost Import).
* **Secondary Target**: Live end-to-end verification of Book-First dual-instance requests against Bookshelf staging stack.
* **Backlog**: Verify/encrypt `bookshelf_api_key` and `bookshelf_audiobooks_api_key` at rest across all settings paths.

**Why:**
Maintaining a verified milestone baseline allows any agent session to immediately resume work without guessing which features are stable or in-flight.

**How to apply:**
* Always check this file and `active-context.md` before planning new features.
* When a feature completes, update this record and propose the next 2-3 logical targets during `/wrapup`.
* When a major milestone concludes, archive historical milestone files into `archive/` with a link in `archive/README.md`.

Related: [[reference-bookshelf-api]], [[reference-metadata-routing]], [[reference-logging-architecture]].

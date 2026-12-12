---
trigger: always_on
---

# 🧠 Mimirr — Memory Index

Pointers only: `- [Title](../memory/<file>.md) — hook`. Max 150 chars/line. Never store raw facts in this index.

## Start of Session & Governance
- [system-rules.md](./system-rules.md) — ⚠ Safety non-negotiables: guarded git, protected files, sensor integrity, user approval
- [feedback-git-safety.md](../memory/feedback-git-safety.md) — ⚠ Read-only git permitted, commits manual in IDE, scratch in .agents-dev/scripts/
- [feedback-sandbox-verification.md](../memory/feedback-sandbox-verification.md) — ⚠ next build/lint break in sandbox; tsc sandboxed, build w/ bypass
- [feedback-react-page-edits.md](../memory/feedback-react-page-edits.md) — ⚠ React return targets, numeric 0 JSX, twMerge & Warm Literary traps

## Bookshelf Integration
- [reference-bookshelf-api.md](../memory/reference-bookshelf-api.md) — ⭐ Dual-instance API v1, Book-First, ManualImport/Rename, local source
- [reference-kindle-delivery.md](../memory/reference-kindle-delivery.md) — ⭐ EPUB pre-flight, <17 MiB compress, SMTP queue, :ro jail

## Metadata & Search Routing
- [reference-metadata-routing.md](../memory/reference-metadata-routing.md) — ⭐ ID prefixes (work:, edition:), foreignBookId cache matching

## Database & Schema
- [reference-bookshelf-api.md](../memory/reference-bookshelf-api.md) — libraryBooks table sync and 404 deleted book pruning
- [feedback-drizzle-sqlite-push.md](../memory/feedback-drizzle-sqlite-push.md) — ⚠ Never use drizzle-kit push; run verify-schema-migrations.ts

## API & Security
- [system-rules.md](./system-rules.md) — ⭐ requireAdmin wrapper, ~8s AbortController timeout, no plaintext credentials

## Logging & Telemetry
- [reference-logging-architecture.md](../memory/reference-logging-architecture.md) — ⭐ Pino singleton, reqId, pino-roll v4, secret redaction

## Environment & Testing
- [project-current-milestones.md](../memory/project-current-milestones.md) — Current state, pending milestones, Bookshelf staging environment

## Active Developer Context & Plans (.agents-dev/)
- [active-context.md](../../.agents-dev/active-context.md) — ⚡ Current session state, active target milestone, key documents
- [progress.md](../../.agents-dev/progress.md) — ⚡ Session history, active milestone tracking, completed phase logs
- [plan-ui-unslop.md](../../.agents-dev/plans/plan-ui-unslop.md) — 📋 Full-app Warm Literary UI unslop (Phases 1–2 complete, Phase 3 next)
- [plan-request-profile-checkboxes.md](../../.agents-dev/plans/archive/plan-request-profile-checkboxes.md) — 📋 Profile checkboxes (Archived)
- [plan-kindle-opf-cover-hardening.md](../../.agents-dev/plans/archive/plan-kindle-opf-cover-hardening.md) — 📋 Kindle OPF hardening (Archived)
- [plan-send-to-kindle.md](../../.agents-dev/plans/archive/plan-send-to-kindle.md) — 📋 Send to Kindle pipeline (Archived)
- [plan-dual-readarr-instances.md](../../.agents-dev/plans/archive/plan-dual-readarr-instances.md) — 📋 Dual Readarr instances (Archived)
- [plan-book-first-addition-flow.md](../../.agents-dev/plans/archive/plan-book-first-addition-flow.md) — 📋 Book-first addition (Archived)


---
name: reference-user-notifications
description: Cross-platform alerts — destination-confirmed reader alerts, zero-dependency Web Push, Email Alerts, Audiobookshelf verifier, admin per-user controls.
metadata:
  type: reference
---

# Cross-Platform User Notifications

Implemented 2026-12-26 (plan: `.agents-dev/plans/completed/2026-12-26-cross-platform-user-notifications-plan.md`).

## 1. Who gets what
* **Readers** get exactly one alert per request, only after destination confirmation (`lib/services/ready-alert.service.ts`):
  - eBook + `sendToKindle` + Kindle enabled/configured → `kindle_ready` when `kindleDeliveryStatus = 'sent'`. Manual sends fire `kindle_ready` directly in `KindleService.sendBookToUserKindle`.
  - eBook without Kindle → `booklore_ready` once `BookLoreService.listLibraryBooks` (`GET /api/v1/books`, filtered by libraryId) contains a title/author match.
  - Audiobook → `audiobookshelf_ready` once `AudiobookshelfService.findAudiobook` (`GET /api/libraries/{id}/search`) matches.
  - BookLore / Audiobookshelf unconfigured → `library_ready` on Bookshelf `available`.
* **Admins** get `request_submitted`, `request_cancelled`, `bookshelf_error`, `request_error`, `kindle_error` (permanent automatic Kindle failure), `destination_unverified` (not found in BookLore/ABS 6 h after download; reader NOT alerted).
* `request_approved` / `request_declined` / `request_available` are **Discord-only** now; `deliverToUser` skips them for inbox/push/email.

## 2. Sweep mechanics
* `requests.notified_available_at` + `ready_destination` (`kindle|booklore|audiobookshelf|library|unverified|expired`). `claim()` sets both atomically with `WHERE notified_available_at IS NULL` before dispatch, so overlapping sweeps never double-send.
* Upgrade backfill: `applyUserNotificationsMigration` stamps every already-available request when it first adds the column, so production upgrades never replay history. Requests older than 7 days are marked `expired`.
* Sweep triggers: 2-min interval in `instrumentation.ts` (after `targetPollActiveRequests`, which early-returns when nothing is active), step 6 of `SyncService.runBackgroundSync`, and end of `KindleService.processPendingDeliveries` when `sent > 0`.
* BookLore refresh / ABS scan are debounced to once per 10 min via `globalThis` timestamps. Title matching: `lib/utils/title-match.ts` (subtitle/article/parenthetical stripping, containment ≥ 6 chars, author token overlap).
* `system_sync` ghost requests are always skipped.

## 3. Delivery channels (`NotificationService.deliverToUser`)
* Rules: global `notification_settings.push_enabled / email_enabled / public_url` + per-user `user_notification_preferences` (`in_app_enabled`, `push_enabled`, `email_enabled` default **false**, `notify_ready`, `notify_admin_requests`, `notify_admin_errors`). Channels fail independently; dispatcher never throws.
* **Web Push** (`lib/services/push.service.ts`): node:crypto only. VAPID P-256 keys auto-generated on boot, private PEM encrypted in `settings` (`vapid_private_key`) via `lib/crypto.ts`; undecryptable key → regenerate + wipe `push_subscriptions`. RFC 8291 `aes128gcm` verified byte-for-byte against Appendix A (`.agents-dev/scripts/push-rfc8291-vector.ts`). Payload is Declarative Web Push (`web_push: 8030`, `notification.navigate` absolute via subscription `app_origin`, top-level `app_badge`). 404/410 → row deleted. `Topic` = `request-<id>`.
* **Email Alerts** (`lib/services/email-notification.service.ts`): reuses Kindle SMTP login (needs host + from + password only, not mount paths). Shared paced queue in `lib/services/smtp-queue.ts` (moved out of `kindle.service.ts`, same `globalThis` keys).
* **Service worker** `public/sw.js`: push → `showNotification`, `notificationclick` focuses an existing window, `pushsubscriptionchange` re-registers. No fetch handler / no caching. Served no-store via `next.config.js` headers.

## 4. Client & admin surfaces
* `lib/client/push.ts`: support detection (`ios-browser` when iOS and not standalone; `insecure` when not a secure context), `subscribeThisDevice()` calls `Notification.requestPermission()` **before** any fetch to keep the user gesture; device ID cached in `localStorage['mimirr:push-device-id']`.
* Logout (`components/layout/header.tsx` → `/api/auth/logout` `{ pushEndpoint }`) unsubscribes locally and deletes the row for that user (shared-device privacy). Subscribe upserts by endpoint and re-links it to the current user.
* Self: `/settings/general` Alerts card (`components/settings/user-notification-settings-card.tsx`), API `/api/user/notifications`, `/api/notifications/push/{public-key,subscribe,test}`.
* Admin: `/settings/users` → Alerts panel (`admin-user-notifications-panel.tsx`), API `/api/users/[id]/notifications` (GET/PATCH/POST test/DELETE device; `system_sync` → 403). Admins cannot add devices for others (browser permission is per device).
* `/settings/audiobookshelf` + `/api/settings/audiobookshelf{,/test}`: API key encrypted, library picker from `GET /api/libraries`; key must belong to an ABS admin to start scans.

**Why:** Readers only care when a book is readable on their device; push needs HTTPS and iOS Home Screen install, so inbox + email remain the fallbacks.

**How to apply:** Add new reader alert types to `READER_READY_TYPES` and admin types to the admin sets in `notification.service.ts`; never call `createNotification` directly for user-facing alerts. Run `npx tsx .agents-dev/scripts/notifications-selftest.ts` and the RFC vector script after touching push or routing code.

Related: [[reference-kindle-delivery]], [[reference-bookshelf-api]], [[feedback-drizzle-sqlite-push]].

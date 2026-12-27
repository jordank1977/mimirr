---
name: reference-kindle-delivery
description: Architecture, pre-flight EPUB pipeline, SMTP pacing, path-jail, and security invariants for Send to Kindle delivery.
metadata:
  type: reference
---

# Send to Kindle Delivery Architecture

Implemented 2026-12-06 across `lib/services/kindle/`, `lib/services/kindle.service.ts`, `lib/db/schema-migrations.ts`, `lib/db/ensure-kindle-schema.ts`, and `app/api/settings/kindle/`, `app/api/user/kindle/`, `app/api/books/[id]/send-to-kindle/`.

## 1. Non-Destructive Pre-Flight Pipeline (`lib/services/kindle/`)
All conversions and repairs run in memory or ephemeral `/tmp/mimirr-kindle-*` workspaces cleaned up in `finally` blocks — the Bookshelf media directory is strictly `:ro`.

* **Format Normalizer (`format-converter.ts`)**:
  - Verifies `stat.size === expectedBookFileSize` (`<= 150 MiB`), throwing retryable `FILE_INCOMPLETE_OR_LOCKED` if a Bookshelf import/rename is in flight.
  - `.pdf`: verifies `%PDF-` magic bytes and size limit without converting.
  - `.kepub` / `.kepub.epub`: strips `koboSpan` wrappers in XHTML spine documents before EPUB pre-flight.
  - `.azw3` / `.mobi`: executes `MOBI_UNPACK_BIN` (`/opt/mobi-venv/bin/mobiunpack`, fallback `mobiunpack` on `PATH`) via `child_process.execFile` (never shell `exec`, `30_000 ms` timeout), feeding `mobi8/*.epub` or assembled `mobi7/` into `runEpubPreflight`.
* **In-Memory EPUB Sanitizer (`epub-preflight.ts`)**:
  - Uses `JSZip` + `fast-xml-parser` (`processEntities: false`, `preserveOrder: true`).
  - **Zip-Bomb & DRM Guards**: Aborts if uncompressed ZIP bytes `> 250 MiB` (`ARCHIVE_LIMIT_EXCEEDED`). Allows font obfuscation URIs (`idpf.org/2008/embedding`, `ns.adobe.com/pdf/enc#rc`) in `META-INF/encryption.xml`; throws non-retryable `DRM_PROTECTED` for any other encrypted entry.
  - **Metadata & Cover Healing**: Overwrites `<dc:title>` and `<dc:creator>` from Bookshelf, normalizes `<dc:language>`, refreshes `<dc:identifier>` (`urn:uuid:...`) on resends/cover injections, transcodes `.webp` covers to `.jpg`, and injects fallback cover if missing. Enforces version-aware cover declarations: EPUB `3.x` gets both `properties="cover-image"` on the manifest `<item>` and `<meta name="cover" content="..."/>`, while EPUB `2.x` strips/omits `properties="cover-image"` and deduplicates `<meta name="cover" content="..."/>`. Guards `xmlns:dc` injection on `<package>` when `<metadata>` already declares it, strips leftover `MOBI-ASIN`/`ASIN`/`AMAZON` `<dc:identifier>` tags (`stripped-asin-identifiers`) while preserving or minting a valid `<package unique-identifier="...">` UUID target, and uses `serializeOpfTree()` (shared with `image-compressor.ts`) to prune inter-element whitespace before formatting OPF XML.
  - **Amazon `PDOC` Thumbnail Platform Notes**: Amazon's web **Manage Your Content and Devices → Docs** table always shows a generic document icon for `PDOC` files, and EOL Kindles running firmware `< 5.15.1` lack `PDOC` Library grid cover extraction (interior **Go To → Cover** and ad-free lock-screen **Display Cover** still work). Firmware `5.15.1+` and Kindle iOS/Android apps render downloaded `PDOC` covers directly from the converted package.
  - **Amazon `E999` & Dark-Mode Repairs**: Strips UTF-8 BOM + control chars (`0x00–0x1F`), ensures `<?xml version="1.0" encoding="utf-8"?>` on line 1, converts undeclared `&nbsp;` to `&#160;`, removes broken/orphaned `<img>` tags, strips `<body id="...">` `#fragment` suffixes in `toc.ncx`/`nav.xhtml`, and neutralizes hardcoded black body text / cramped line-height in CSS.
  - **W3C OCF Byte-Offset-30**: `buildCompliantEpubBuffer` always writes `mimetype` first with `compression: 'STORE'` (bytes `30..38 === "mimetype"`, `38..58 === "application/epub+zip"`).
* **Adaptive `< 17.0 MiB` Compression (`image-compressor.ts`)**:
  - Invoked only when EPUB exceeds `maxBytes` (default `17 * 1024 * 1024 = 17,825,792` bytes, keeping Base64 MIME payload under Gmail's 25 MB `DATA` ceiling).
  - `sharp.cache(false)` with concurrency `1`: Pass 1 downscales large images (`1264x1680` JPEG q75) and transcodes opaque PNGs `> 400 KB` to JPEG; Pass 2 downscales interior images (`1000x1400` JPEG q60), prunes unreferenced ZIP entries, and strips embedded fonts `> 200 KB`. Throws `FILE_TOO_LARGE_AFTER_COMPRESSION` if still over limit.

## 2. Queue, Poller/Sync Sweep & Cold-Boot Recovery
* **`KindleService` (`lib/services/kindle.service.ts`)**:
  - `globalThis.__mimirrKindleQueue`: sequential FIFO queue with `4_000 ms` pacing between SMTP sends.
  - `globalThis.__mimirrKindleCooldowns`: 60-second per-`${userId}:${bookId}` duplicate-click guard.
  - `nodemailer` enforces `connectionTimeout: 10_000`, `greetingTimeout: 10_000`, `socketTimeout: 45_000`, `TLSv1.2+`, and single-recipient emails (never `BCC`).
  - `processPendingDeliveries()` sweeps `instance = 'ebook'`, `status IN ('available', 'Available')`, `sendToKindle = true`, `kindleDeliveryStatus = 'pending'`, triggered after `RequestService.targetPollActiveRequests()`, `SyncService.reconcileWithReadarr()` (`ebook`), and `approve/route.ts` immediate availability. Retries transient errors up to 3 attempts.
* **Cold-Boot Recovery (`lib/db/schema-migrations.ts` & `lib/db/ensure-kindle-schema.ts`)**:
  - Runs at container boot via `lib/db/migrate-startup.ts` and at app startup in `instrumentation.ts`; adds `users` (`kindle_email`, `auto_send_to_kindle`) and `requests` (`send_to_kindle`, `kindle_delivery_status`, `kindle_sent_at`, `kindle_error`, `kindle_attempts`) columns idempotently with Drizzle-exact SQL defaults (`DEFAULT false` / `DEFAULT 0` / `DEFAULT 'none'`) and resets stuck `processing` rows to `pending`.

## 3. Docker `:ro` Path-Jail & Security Invariants
* **Path-Jail (`resolveJailedLocalBookPath` in `lib/services/kindle/kindle-config.ts`)**: Maps `bookshelfRemotePathPrefix` -> `mimirrLocalPathPrefix`, resolves `fs.promises.realpath()`, and asserts `resolvedTarget` stays strictly inside `jailRoot + path.sep` (rejects `..` and symlink escapes).
* **Docker Runtime (`Dockerfile`, `docker-compose.yml`)**: Installs `mobi` into `/opt/mobi-venv` (`MOBI_UNPACK_BIN`) with `python3-minimal` in `runner`; mounts library `:ro` and documents `group_add: ["1000"]` for `nextjs` (`uid=1001`) read access. `gosu nextjs` drops gids that exist only via `group_add`, so `scripts/docker-entrypoint.sh` first adds `nextjs` to every non-root gid in `id -G` (creating `hostgid<gid>` when missing). Check with `grep Groups /proc/1/status`.
* **Security**: Open-relay prevention (`send-to-kindle` `.strict()` Zod schema, recipient always read from `users.kindleEmail`), `kindle_smtp_password` encrypted via `aes-256-gcm` (`lib/crypto.ts`) and masked as `hasPassword: boolean`, `smtpPassword`/`smtpPass` redacted in Pino (`lib/utils/logger.ts`), and 8s `AbortController` timeouts on Bookshelf/cover `fetch()` calls.
* **Settings save rules (2026-12-26)**: `kindleSettingsSchema` requires SMTP host, From email, and both path prefixes only when `enabled` is true, so admins can save blank fields with Kindle off. `clearSmtpPassword: true` removes the stored password. Email Alerts share this SMTP login, so clearing host or From email stops Email Alerts too.

**Why:**
Provides exact thresholds, error codes, and security invariants so future changes to Bookshelf, Docker, or Kindle delivery do not regress OCF compliance, Gmail MIME limits, or path-jail isolation.

**How to apply:**
Reference this file before modifying `lib/services/kindle/`, `KindleService`, `Dockerfile` Python venv setup, or `RequestService`/`SyncService` delivery sweeps.

Related: [[reference-bookshelf-api]], [[reference-logging-architecture]], [[AGENTS.md]].

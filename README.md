# Mimirr

**A clean, user-friendly book request application for [Bookshelf](https://github.com/pennydreadful/Bookshelf).**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=flat-square)](https://opensource.org/licenses/MIT)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?style=flat-square&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue?style=flat-square&logo=typescript)](https://www.typescriptlang.org/)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle_ORM-0.30-purple?style=flat-square)](https://orm.drizzle.team/)

## What is Mimirr?

Mimirr is a self-hosted web application that gives your friends and family a beautiful, easy-to-use interface to discover books, check if they are already in your library, and request new ones. 

Mimirr provides a modern, book-focused experience that connects directly to your local Bookshelf instances (supporting separate **eBooks** and **Audiobooks** stacks), acting as the perfect "front door" to your digital library.

---

## Features

### 1. Direct & Dual-Instance Bookshelf Integration
Mimirr doesn't rely on fragile third-party websites to look up book covers or descriptions. All search queries and book data are pulled directly from your local Bookshelf API, meaning your search results are always accurate and perfectly matched to your setup. Admins can connect independent **Bookshelf (eBooks)** and **Bookshelf (Audiobooks)** instances while end users choose from a single unified Quality Profile dropdown.

### 2. Smart Sync & Status Tracking
Mimirr doesn't just handle new requests; it knows exactly what you already own. It automatically scans your existing Bookshelf library in the background to prevent duplicate requests. When searching, users will see clear, color-coded badges indicating if a book is **Available** (already in your library), **Processing** (currently downloading), **Requested** (waiting for approval), or **Unreleased**. 

### 3. Self-Healing Schema
The Docker container automatically initializes and upgrades its SQLite database schema on boot via non-destructive, idempotent startup migrations (`lib/db/migrate-startup.ts`), ensuring users never need to manually run migration files or risk destructive schema pushes during updates.

### 4. Automated & On-Demand Send to Kindle
Users can configure their personal `@kindle.com` or `@free.kindle.com` address to receive eBooks automatically upon request fulfillment or on demand from any available book page or request card. Mimirr reads your Bookshelf eBook library from a strictly read-only (`:ro`) mount and runs a non-destructive pre-flight pipeline that converts `.azw3`, `.mobi`, and `.kepub` files to `.epub`, repairs Amazon `E999` XML/UTF-8/cover defects, and downscales oversized images under Gmail's attachment ceiling.

### 5. Per-User Request Auto-Approval
Administrators can toggle automatic book request approval per user (including admin accounts) from **Settings → Users**. All accounts default to manual approval until enabled, and auto-approved requests immediately enter the sequential Bookshelf approval queue upon submission.

### 6. Ready alerts on every device
Readers receive one alert when a requested book is ready: after Mimirr sends it to their Kindle, after BookLore lists it, or after Audiobookshelf lists the audiobook (or as soon as an audiobook finishes downloading, if they prefer). Readers can also opt into request approval, decline, and personal Kindle failure alerts, while admins toggle granular request-queue and server-error alerts. Alerts go to the in-app inbox, to push notifications on desktop browsers, Android, and iPhone or iPad Home Screen apps (iOS 16.4 and later), and to email through the SMTP login saved for Kindle delivery. On sign-in, Mimirr detects unlinked browsers and Home Screen apps and offers a one-tap push setup bar. Push notifications need Mimirr behind HTTPS. Each person chooses their channels and alert rules under **Settings → General**, and admins can change any account under **Settings → Users → Manage**. Connect Audiobookshelf under **Settings → Audiobookshelf** with an API key from an Audiobookshelf admin account.

---

## Quick Start (Docker)

Mimirr is designed to be easily deployed via Docker Compose. Ensure you have your Bookshelf API key and URL ready.

```yaml
version: '3.8'

services:
  mimirr:
    image: ghcr.io/jordank1977/mimirr:latest
    container_name: mimirr
    ports:
      - "8788:8788"
    volumes:
      - mimirr-data:/app/config
      # - /path/to/ebooks:/books:ro  # Optional: read-only eBook mount for Send to Kindle
    environment:
      - NODE_ENV=production
      - DATABASE_URL=file:/app/config/db.sqlite
      # - SYNC_INTERVAL_MINUTES=15
    restart: unless-stopped

volumes:
  mimirr-data:
    driver: local
```

Start the container:
```bash
docker-compose up -d
```
Access the initial setup wizard at `http://localhost:8788`.

### Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `DATABASE_URL` | Connection string for the SQLite database. | `file:/app/config/db.sqlite` |
| `SYNC_INTERVAL_MINUTES` | The background polling frequency for the Bookshelf library sync engine in minutes. | `15` |
| `NODE_ENV` | Environment context. | `production` |

---

## Documentation Hub

For deep-dive configurations, production rollouts, or local development, consult the detailed guides in our `/docs` folder:

* [**Deployment Guide (`docs/DEPLOYMENT.md`)**](docs/DEPLOYMENT.md): Detailed reverse-proxy setups, volume persistence, and environment configurations.
* [**Production Checklist (`docs/PRODUCTION-READY.md`)**](docs/PRODUCTION-READY.md): Security best practices and logging configurations.
* [**Development Setup (`docs/GIT_SETUP.md`)**](docs/GIT_SETUP.md): Instructions for cloning, migrating the database, and running the dev server.

---

## Technology Stack

- **Framework**: Next.js 15 (App Router) with React 19
- **Database**: SQLite with Drizzle ORM
- **Styling**: Tailwind CSS & Shadcn/UI
- **Containerization**: Multi-arch Docker (`linux/amd64`, `linux/arm64`)

---

## Contributing

Contributions are welcome! Please ensure you review the Development Setup guide in the `/docs` folder before opening Pull Requests.

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## License

Distributed under the MIT License. See [LICENSE](LICENSE) for more information.

# Mimirr — Agent Map

- **Stack:** Next.js 15, React 19, Drizzle ORM + libSQL, Nodemailer, Pino, Zod.
- **Commands:** `npm run dev`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run db:generate`.
- **Map:** `app/` (App Router UI & API), `components/`, `lib/` (Drizzle DB, Bookshelf API, Kindle delivery, Pino logger), `types/`.
- **Memory:** See [.agents/rules/memory-index.md](.agents/rules/memory-index.md).
- **Verify:** Run `.agents/workflows/verify.md` and inspect UI via Playwright or `/browser`.

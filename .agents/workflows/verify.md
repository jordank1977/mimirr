---
description: Deterministic workspace verification suite
---

# Verify Workspace

Run these checks in order before `/full-stop` or `/wrapup`:

1. `npx tsc --noEmit`
2. `npx tsx lib/db/verify-schema-migrations.ts`
3. `npm run build` (run outside the terminal sandbox; see `feedback-sandbox-verification.md`)
4. Check UI routes via browser verification when UI files changed.

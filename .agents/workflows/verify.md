---
description: Deterministic workspace verification suite
---

# Verify Workspace

Run these checks in order before `/full-stop` or `/wrapup`:

1. `npx tsc --noEmit`
2. `npm run lint`
3. Check UI routes via Playwright.

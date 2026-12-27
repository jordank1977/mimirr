---
name: feedback-sandbox-verification
description: Next.js build/lint fail falsely inside the agent terminal sandbox on Windows; how to verify correctly.
metadata:
  type: feedback
---

Inside the agent terminal sandbox, `next build` / `next lint` fail to detect the installed `typescript` package (5.9.3 resolves fine via `node -e "require.resolve('typescript')"`). Consequences observed 2026-10-14:
* `npm run build` → false `Module not found: Can't resolve '@/lib/utils/logger'` errors (tsconfig `paths` aliases never load; only the first `@/` import per file is reported, so it looks file-specific).
* `npm run lint` → "Installing devDependencies (npm): typescript, @types/react, @types/node" and hangs (no network). Can mutate `package.json` if left running.
* `npm install <pkg>` → hangs silently inside the sandbox with empty log output (no network; `npm` retries HTTP requests indefinitely). Observed 2026-12-06: if a sandboxed `npm install` shows no progress within ~10–15s, cancel the task and rerun with `BypassSandbox: true` (keeping `toolSummary` identical).

`npx tsc --noEmit` and `npx tsx <file>` work normally in the sandbox.

**Plan cards from other conversations (2026-12-26):** Listing `~/.gemini/antigravity/brain/` is blocked, and short IDs like `2692608d` do not resolve. Grep `.agents-dev/` for the full conversation ID, then `read_file` the card by its full path.

**Browser QA (2026-12-26):** The Playwright MCP browser (`chrome-for-testing`) is not installed, and installing it needs approval. Use the `browser` subagent instead. Start the dev server with `BypassSandbox: true` and `DATABASE_URL=file:<scratch>/qa.sqlite` so the subagent can reach it. Stop it before `npm run build`, since both use `.next/`.

**Self-tests that call `encrypt()`:** `lib/crypto.ts` creates `config/encryption.key` relative to `process.cwd()` at import time. Run `process.chdir(<temp dir>)` before importing app modules, as `.agents-dev/scripts/bookshelf-key-encryption-selftest.ts` does.

**ESLint is not configured (verified 2026-12-26):** The repo has no ESLint config file. Even outside the sandbox, `npm run lint` (`next lint`) stops at an interactive "How would you like to configure ESLint?" prompt and exits `1`. It creates no files. This is not a code failure. Use `npx tsc --noEmit` + `npm run build` (bypass) as the gate until the user approves adding an ESLint config.

**Why:**
Without this, an agent may misdiagnose a sandbox artifact as a code regression and "fix" working imports, or leave a lint process attempting package installs.

**How to apply:**
* Run `npx tsc --noEmit` sandboxed as the fast type gate.
* Run `npm run build` with `BypassSandbox: true` directly (it includes Next's lint + type validation step). Do not run standalone `npm run lint` sandboxed; if it starts "Installing dependencies", kill it immediately and confirm `git status` shows no `package.json` / lockfile changes.
* The `⚠ Failed to copy traced files ... (main)/page_client-reference-manifest.js` ENOENT warning during standalone trace collection is non-fatal (build exits 0).

Related: [[feedback-git-safety]], [[AGENTS.md]].

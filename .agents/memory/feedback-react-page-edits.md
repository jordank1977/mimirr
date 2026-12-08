---
name: feedback-react-page-edits
description: Prevent multi-match edit collisions around React early-return guards and keep secondary action errors isolated from fatal page error state.
metadata:
  type: feedback
---

When editing React page components that contain early loading or error returns (`if (loading) return (...)`, `if (error || !data) return (...)`):
1. Never pass a bare `return (` line as an `edit_file` `Target` — `edit_file` replaces every matching occurrence in the file, injecting code before null-narrowing guards. Always include unique surrounding lines around the main JSX `return (`.
2. Keep secondary user-action errors (such as on-demand Send to Kindle failures or 429 cooldowns) in a dedicated inline feedback state rather than the page's fatal load-error state (`setError`), which replaces the entire detail view with a blank fallback screen.
3. Avoid light Tailwind color utilities paired with `dark:` overrides (e.g., `bg-blue-50 dark:bg-blue-900/20`) — `tailwind.config.ts` sets `darkMode: 'class'` while `app/layout.tsx` renders `<html lang="en">` without `class="dark"`, causing `bg-blue-50` to render as a bright white box. Always use verified project tokens from `tailwind.config.ts` (`bg-background`, `bg-background-card`, `bg-background-hover`, `text-foreground`, `text-foreground-muted`, `border-border`, `bg-primary/10`, `border-primary/30`) or translucent semantic colors (`bg-blue-500/10 border-blue-500/30 text-blue-400`); do NOT use undefined shadcn tokens like `bg-card` or `text-muted-foreground`.

**Why:**
During Phase 7 implementation on `app/(main)/book/[id]/page.tsx`, targeting `return (` matched all three `return (` statements and injected `book.instanceStates` references above `if (error || !book)`, causing `TS18047` until cleaned up. Similarly, reusing `setError` on `BookPage` would unmount `<BookDetails />` on transient action errors.

**How to apply:**
* Include 3–5 lines of unique context before `return (` in `edit_file` calls on React components.
* Use dedicated `actionFeedback` / `toast` states for post-load mutations on detail pages.

Related: [[system-rules]], [[feedback-sandbox-verification]].

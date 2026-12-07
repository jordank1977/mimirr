---
name: feedback-react-page-edits
description: Prevent multi-match edit collisions around React early-return guards and keep secondary action errors isolated from fatal page error state.
metadata:
  type: feedback
---

When editing React page components that contain early loading or error returns (`if (loading) return (...)`, `if (error || !data) return (...)`):
1. Never pass a bare `return (` line as an `edit_file` `Target` — `edit_file` replaces every matching occurrence in the file, injecting code before null-narrowing guards. Always include unique surrounding lines around the main JSX `return (`.
2. Keep secondary user-action errors (such as on-demand Send to Kindle failures or 429 cooldowns) in a dedicated inline feedback state rather than the page's fatal load-error state (`setError`), which replaces the entire detail view with a blank fallback screen.
3. Avoid light Tailwind color utilities paired with `dark:` overrides (e.g., `bg-blue-50 dark:bg-blue-900/20`) — `tailwind.config.ts` sets `darkMode: 'class'` while Mimirr renders its dark theme via CSS custom properties without `class="dark"` on `<html>`, causing `bg-blue-50` to render as a bright white box. Always use theme-native tokens (`bg-primary/10`, `border-primary/30`, `bg-card`, `text-foreground`, `text-muted-foreground`, `variant="secondary"`).

**Why:**
During Phase 7 implementation on `app/(main)/book/[id]/page.tsx`, targeting `return (` matched all three `return (` statements and injected `book.instanceStates` references above `if (error || !book)`, causing `TS18047` until cleaned up. Similarly, reusing `setError` on `BookPage` would unmount `<BookDetails />` on transient action errors.

**How to apply:**
* Include 3–5 lines of unique context before `return (` in `edit_file` calls on React components.
* Use dedicated `actionFeedback` / `toast` states for post-load mutations on detail pages.

Related: [[system-rules]], [[feedback-sandbox-verification]].

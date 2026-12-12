---
name: feedback-react-page-edits
description: Prevent multi-match edit collisions around React early-return guards and keep secondary action errors isolated from fatal page error state.
metadata:
  type: feedback
---

When editing React page components that contain early loading or error returns (`if (loading) return (...)`, `if (error || !data) return (...)`):
1. Never pass a bare `return (` line as an `edit_file` `Target` — `edit_file` replaces every matching occurrence in the file, injecting code before null-narrowing guards. Always include unique surrounding lines around the main JSX `return (`.
2. Keep secondary user-action errors (such as on-demand Send to Kindle failures or 429 cooldowns) in a dedicated inline feedback state rather than the page's fatal load-error state (`setError`), which replaces the entire detail view with a blank fallback screen.
3. `app/layout.tsx` sets `class="dark"` on `<html>` with `Instrument Sans` (`--font-sans`), `Newsreader` (`--font-serif`), and `JetBrains Mono` (`--font-mono`) self-hosted via `next/font/local` from `app/fonts/*.woff2` (SIL OFL-1.1) — never `next/font/google` (which breaks CI Docker builds due to Google Fonts `/l/font?kit=` extensionless URLs in Next.js `#99114`), and `tailwind.config.ts` uses the Warm Literary dark ramp (`bg-background-deep`, `bg-background`, `bg-background-card`, `bg-background-hover`, `text-foreground`, `text-foreground-secondary`, `text-foreground-muted`, `border-border`, `border-border-light`, `ease-unslop`). Never use light-mode `bg-*-50` / `bg-*-100` surfaces or undefined shadcn tokens (`bg-card`, `bg-muted`, `text-muted-foreground`).
4. Always pair `bg-primary` (`#d98a3c` warm amber) with `text-primary-foreground` (`#161513` dark ink, 6.73:1 contrast) — never `text-white`.
5. Keep `border.DEFAULT` and `border.light` in `tailwind.config.ts` as hex strings (`#2a2825` / `#383530`), never `rgba(...)`, so Tailwind v3 opacity modifiers (`border-border/60`) compose cleanly.
6. Base `<Card>` (`components/ui/card.tsx`) does not include `hover:bg-background-hover`; static container cards stay static and interactive cards opt into hover surface/border steps explicitly.
7. Never write bare numeric JSX conditionals like `{book.pageCount && (...)}` — when the number is `0`, React renders a stray literal `"0"` into the layout. Always use an explicit boolean comparison (`{book.pageCount != null && book.pageCount > 0 && (...)}`).
8. When overriding `buttonVariants()` (e.g., on `AlertDialogAction` in `ConfirmDialog`) via `cn()` / `tailwind-merge`, override `hover:bg-*` explicitly (e.g., `bg-accent-red text-white hover:bg-accent-red/90 shadow-none`) — `hover:opacity-90` will not clear `hover:bg-primary-hover`.

**Why:**
During Phase 7 implementation on `app/(main)/book/[id]/page.tsx`, targeting `return (` matched all three `return (` statements and injected `book.instanceStates` references above `if (error || !book)`, causing `TS18047` until cleaned up. Similarly, reusing `setError` on `BookPage` would unmount `<BookDetails />` on transient action errors, and Phase 1 of the Warm Literary UI unslop introduced warm amber `#d98a3c` and static `<Card>` primitives.

**How to apply:**
* Include 3–5 lines of unique context before `return (` in `edit_file` calls on React components.
* Use dedicated `actionFeedback` / `toast` states for post-load mutations on detail pages.
* Use only verified Warm Literary tokens from `tailwind.config.ts` and `text-primary-foreground` on `bg-primary` fills.
* Use explicit `> 0` numeric JSX guards and explicit `hover:bg-*` `twMerge` overrides on `buttonVariants()` customizations.

Related: [[system-rules]], [[feedback-sandbox-verification]].

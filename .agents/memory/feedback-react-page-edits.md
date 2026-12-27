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
9. Native `<select>` chevrons in Chromium webviews: in Antigravity's Chromium webview on dark mode, native `<select>` elements still paint their built-in dropdown arrow even when `appearance-none` / inline `WebkitAppearance: 'none'` is applied; overlaying a custom `ChevronDown` SVG produces a double-arrow defect. Keep native `<select>` controls without a duplicate overlay icon.
10. Bordered `<fieldset>` + `<legend>` cutouts: browser user-agent styles punch a cutout gap into bordered `<fieldset>` top borders around `<legend>` and apply `min-inline-size` quirks; prefer `<div role="group"|"radiogroup" aria-labelledby="...">` with a quiet left hairline (`border-l border-border`) instead of nested bordered `<fieldset>` boxes.
11. Accessible table row selection, input IDs, and GPU-safe progress bars: always pass an explicit `id="..."` whenever using `<Input label="..." />` so `<label htmlFor={props.id}>` binds cleanly; never attach `onClick` to `<tr>` or `<td>` elements (render a `<button type="button" aria-pressed={...}>` inside the primary cell instead); and never animate progress bar `width` with `transition-all` (use `origin-left transition-transform` with `transform: scaleX(...)` and `motion-reduce:transition-none`).
12. Password-manager pre-hydration `<input>` mutations & Next.js `[role="alert"]` route announcer (2026-12-26): on SSR-rendered auth pages (`/login`, `/register`, `/setup`), Chrome's built-in autofill and password-manager extensions inject `style="caret-color: transparent"` onto `<input autoComplete="username"|"current-password">` before React 19 hydrates—keep `suppressHydrationWarning` on the native `<input>` inside `components/ui/input.tsx`. In Playwright QA against Next.js App Router, `<next-route-announcer>` also mounts with `role="alert"`, so always scope form error selectors (`form [role="alert"]`) instead of waiting on bare `[role="alert"]`.

**Why:**
During Phase 7 implementation on `app/(main)/book/[id]/page.tsx`, targeting `return (` matched all three `return (` statements and injected `book.instanceStates` references above `if (error || !book)`, causing `TS18047` until cleaned up. Similarly, reusing `setError` on `BookPage` would unmount `<BookDetails />` on transient action errors, and Phase 1 of the Warm Literary UI unslop introduced warm amber `#d98a3c` and static `<Card>` primitives.

**How to apply:**
* Include 3–5 lines of unique context before `return (` in `edit_file` calls on React components.
* Use dedicated `actionFeedback` / `toast` states for post-load mutations on detail pages.
* Use only verified Warm Literary tokens from `tailwind.config.ts` and `text-primary-foreground` on `bg-primary` fills.
* Use explicit `> 0` numeric JSX guards and explicit `hover:bg-*` `twMerge` overrides on `buttonVariants()` customizations.

Related: [[AGENTS.md]], [[feedback-sandbox-verification]].

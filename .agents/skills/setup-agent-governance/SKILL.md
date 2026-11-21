---
name: setup-agent-governance
description: >-
  Interactive project-agnostic skill to bootstrap or upgrade an Antigravity
  8-Step Studio Agent Governance Harness (Lead Producer, Principal QA, and
  dynamic Principal Specialist sub-agents), deterministic file-boundary locks,
  7-layer memory architecture, and operational skills (.agents/skills/) tailored
  to any repository. Use when invoking /setup-agent-governance or asking to set
  up studio agent rules, sub-agents, memory, and skills.
---

# 🚀 Studio Agent Governance, Layered Memory & Skills Bootstrap (`/setup-agent-governance`)

Establishes a project-agnostic, studio-grade multi-agent governance harness (`.agents/agents/*.md`), deterministic single-writer file locks, 7-layer memory architecture, and modular Agent Skills (`.agents/skills/<name>/SKILL.md`) tailored to any repository. Enforces 2026 Harness Engineering principles: Hub-and-Spoke Studio Orchestration (`lead-producer` + `principal-qa` + dynamic specialist bench), Single-Writer Phase Locking, End-User `/browser` QA Verification, 3-Strike Circuit Breakers, Anti-Reward Hacking & Sensor Integrity, Cognitive Debt prevention, Supply-Chain & Sandbox safety, Progressive Disclosure, Guarded Uncommitted Git, and optional Clean-Room PII sanitization.

> [!IMPORTANT]
> **Antigravity Skills & Custom Agents Standard (`agentskills.io` & `.agents/agents/`)**:
> - Legacy `.agents/workflows/*.md` files are deprecated in favor of **Workspace Skills** at `.agents/skills/<name>/SKILL.md`.
> - Every skill folder name `<name>` must be **lowercase alphanumeric with hyphens only** (`[a-z0-9-]`, max 64 chars) and match the `name` field in `SKILL.md` YAML frontmatter.
> - Custom studio agents live in `.agents/agents/<name>.md` with YAML frontmatter (`name`, `description`, `mainAgent`, `subagent`, `tools`, `skills`).
> - Rules in `.agents/rules/*.md` must remain **under 24 KB** (`24,000` bytes) with a shared `20,000`-token always-on budget.
> - **Interactive Modal Mandate (`ask_question`)**: Every user interview in this skill (and by `lead-producer` during Step 1 Vision Intake) MUST be presented via the `ask_question` tool (`questions` array with `question`, `options`, and `is_multi_select`) so the user gets the interactive in-chat click-to-respond modal with pre-populated choices and a free-text custom write-in option. NEVER ask plain-text numbered questions in chat when `ask_question` is available.

---

### Step 1: Pre-Flight Workspace & Environment Inspection (Silent)
Silently inspect the repo before prompting the user to infer stack and project-type defaults:
1. **Stack, Archetype & Entrypoints**: Inspect manifests (`package.json`, `pnpm-workspace.yaml`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `*.sln`/`*.csproj`, `ProjectSettings/ProjectVersion.txt`, `*.uproject`, `godot.project`, `Makefile`, `docker-compose.yml`) and directory structure to infer:
   - The likely **Project Archetype** (Web App / SaaS, Browser or Engine Game, Backend API / Microservice, CLI / DevTool, Full-Stack Monorepo, or Desktop/Mobile App).
   - Verification scripts (`build`, `test`, `lint`, `typecheck`, `check`) and local dev-server startup commands/ports for live QA testing.
2. **OS & Native Shell**: Detect host OS and active harness shell (`pwsh`, `bash`, `zsh`, `cmd`) so generated rules, hooks, and skills use native shell syntax without wrapper subshells.
3. **Candidate Directory Globs**: Map top-level and `src/` folders so you can recommend concrete file-ownership globs for each specialist sub-agent in Step 2.
4. **Idempotency & Legacy Workflow Detection**:
   - Check `.gitignore`, `.agents/agents/`, `.agents/rules/`, `.agents/memory/`, `.agents/skills/`, `.agents/hooks.json`, and `.agents-dev/`.
   - If legacy `.agents/workflows/*.md` files exist, plan to migrate them into `.agents/skills/<lowercase-name>/SKILL.md` and remove `.agents/workflows/`.
   - Do NOT overwrite existing memory topic files, active plans, or progress history; preserve existing artifact rules and only upgrade/scaffold as approved.

---

### Step 2: Two-Pass Interactive Discovery Modal (`ask_question`)

> [!CRITICAL]
> You MUST invoke the `ask_question` tool to render the clickable in-chat modal UI. Prefix detected defaults with `(Recommended)`. Always include a final option reminding the user they can also use the modal's custom write-in field for bespoke requirements.

#### Pass 1: Project Archetype, PII Sanitation & Git Policy
Invoke `ask_question` with the first batch of foundational questions:

* **Q1 (`is_multi_select: false`) — Project Type:** `"What kind of project is this? (Used to recommend your Principal Sub-Agent roster in the next step)"`
  - `Web / Browser Game or Interactive Simulation (Game Design, UI/UX, Core Engine/State, Tech Art/Audio)` *(Prefix with `(Recommended)` if game/canvas/WebGL/Phaser/Three.js/Unity/Unreal detected)*
  - `Full-Stack Web Application or SaaS (Frontend UI/UX, Backend/API Engineer, Data/Schema Architect)`
  - `Frontend / UI Application or Design System (UI/UX Specialist, State & Integration Engineer)`
  - `Backend API, CLI, Homelab Service, or Systems Tool (Core Systems Engineer, Data/Infra Specialist, Security/API Specialist)`
  - `Custom / Multi-Disciplinary Project (I will select or write in custom specialists next)`
* **Q2 (`is_multi_select: false`) — PII Sanitation Skill:** `"Does this project need a PII & clean-room codebase sanitation skill (/sanitize-codebase)?"`
  - `(Recommended) Yes — Full Clean-Room PII Registry (.agents-dev/sanitize-rules.json) + /sanitize-codebase skill`
  - `Yes — Codebase, dead-export & governance hygiene /sanitize-codebase skill only (No local PII registry)`
  - `No — Skip /sanitize-codebase entirely for this project`
* **Q3 (`is_multi_select: false`) — Uncommitted Working Tree & Hook Guardrails:** `"How should we enforce uncommitted changes and single-agent file locking?"`
  - `(Recommended) Strict Studio Lock: Keep all phase/bug edits uncommitted until Step 8 + deterministic .agents/hooks.json PreToolUse blocker (blocks git commits & out-of-scope file edits)`
  - `Prompt-Enforced Studio Lock: Keep all edits uncommitted + Lead Producer git status diff audits (No hooks.json file)`

#### Pass 2: Dynamic Specialist Roster, File Locks & Verification Sensors
Based on the user's answer to **Q1**, immediately invoke `ask_question` a second time with tailored options:

* **Q4 (`is_multi_select: true`) — Specialist Sub-Agent Bench (Besides `lead-producer` and `principal-qa`):**
  `"Besides Lead Producer (your main contact) and Principal QA (final end-user check), which Principal sub-agents should we scaffold for this project?"`
  *(Dynamically populate options & inferred directory globs from Step 1 based on Q1's answer, marking the matching archetype set with `(Recommended)`:)*
  - **If Game / Simulation selected in Q1:**
    - `(Recommended) principal-game-designer — Gameplay systems, economy/math tuning, progression & entity configs (e.g., src/data/**, src/config/**, src/systems/**)`
    - `(Recommended) principal-engineer — Core runtime, state architecture, services & build stability (e.g., src/core/**, src/lib/**, src/hooks/**, src/app/**)`
    - `(Recommended) principal-ui-ux — HUD, menus, components, responsive layouts & styling (e.g., src/components/**, src/styles/**, src/ui/**)`
    - `(Recommended) principal-tech-artist — Shaders, animations, VFX, canvas rendering & audio assets (e.g., src/assets/**, src/fx/**, public/**)`
  - **If Full-Stack / Web App selected in Q1:**
    - `(Recommended) principal-ui-ux — Components, views, styling, responsive viewports & accessibility (e.g., src/components/**, src/app/**, src/styles/**)`
    - `(Recommended) principal-engineer — Business logic, state, API routes, integrations & services (e.g., src/lib/**, src/server/**, src/api/**, src/hooks/**)`
    - `(Recommended) principal-data-architect — Database schemas, migrations, models & queries (e.g., prisma/**, drizzle/**, src/db/**)`
  - **If Backend / CLI / Systems Tool selected in Q1:**
    - `(Recommended) principal-systems-engineer — Core runtime, CLI commands, business logic & workers (e.g., src/core/**, src/cmd/**, internal/**)`
    - `(Recommended) principal-api-integrator — Endpoints, external clients, protocols & auth middlewares (e.g., src/api/**, src/clients/**)`
    - `(Recommended) principal-data-infra — Storage, schemas, caching, Docker/deployment configs (e.g., src/db/**, deploy/**)`
* **Q5 (`is_multi_select: true`) — Verification Sensors & End-User QA `/browser` Config:**
  `"Which verification gates and live end-user QA checks should run?"`
  - `(Recommended) Live /browser End-User QA: Spin up local app & test button clicks, E2E user flows, Console errors, and Desktop/Laptop/Mobile screen resolutions for off-screen/broken UI`
  - `(Recommended) Fast Sandboxed Sensor: <detected typecheck/unit test command, e.g., npx tsc --noEmit>`
  - `(Recommended) Full Build/Lint Sensor: <detected build/lint command, noting if BypassSandbox: true is needed>`
* **Q6 (`is_multi_select: true`) — Protected Files, Supply-Chain Gate & Memory Domains:**
  `"Confirm protected resources and initial architectural memory domains:"`
  - `(Recommended) Protect .env*, secrets/keys (*.key, *.pem), local DBs (*.sqlite, *.db), and .git/ / .github/`
  - `(Recommended) Supply-Chain Gate: Forbid unapproved package installs or lockfile mutations`
  - `(Recommended) Seed Memory Domains: <3–5 inferred repo domains + Studio Governance & QA Lessons>`

---

### Step 3: Configure Version Control (`.gitignore`)
1. Ensure `.agents-dev/` (including `.agents-dev/active-lock.json` and `.agents-dev/qa/`) and root `agent-scratch.*` test files are ignored in root `.gitignore`:
   - Add `# .agents/ IS tracked (governance, studio agents & skills as code). Ephemeral plans, locks, QA reports & root scratch stay local:`
   - Add `.agents-dev/` and `agent-scratch.*` to `.gitignore`.
2. **Governance as Code**: Verify `.agents/` (including `.agents/agents/`, `.agents/rules/`, `.agents/memory/`, and `.agents/skills/`) is NOT ignored so studio roles and rules co-evolve with the project.

---

### Step 4: Scaffold Directory Tree
Create any missing directories (skip `.agents-dev/sanitize/` and `.agents/skills/sanitize-codebase/` if the user answered `No` to Q2):
- `.agents/agents/`
- `.agents/rules/`
- `.agents/memory/archive/`
- `.agents/memory/session-logs/`
- `.agents/skills/wrapup/`
- `.agents/skills/sanitize-codebase/` *(Only if Q2 != No)*
- `.agents-dev/plans/archive/`
- `.agents-dev/qa/archive/`
- `.agents-dev/research/`
- `.agents-dev/logs/`
- `.agents-dev/scripts/`
- `.agents-dev/sanitize/` *(Only if Q2 != No)*

---

### Step 5: Synthesize Core Rules (`.agents/rules/`) & Deterministic File/Git Hooks

#### 1. `.agents/rules/system-rules.md`
Synthesize using Step 1 & Step 2 answers (`< 24 KB`, `trigger: always_on` frontmatter, 10 project-tailored sections):
1. **Studio Hub-and-Spoke Architecture & Role Authorizations (CRITICAL)**:
   - The **Lead Producer (`lead-producer`)** is the primary user-facing orchestrator. It has **ZERO write access to production source code**; it may only read the workspace, write governance/plan/bug docs in `.agents-dev/` and `.agents/memory/`, update `.agents-dev/active-lock.json`, and invoke sub-agents (`invoke_subagent`).
   - **Single-Writer Phase Invariant**: Source files may ONLY be created or modified by a designated **Principal Specialist Sub-Agent** (`principal-*`) during an active, user-approved phase or bug-fix assignment, and strictly within the directory globs unlocked for that phase in `.agents-dev/active-lock.json`. Never run two specialist sub-agents concurrently.
   - **Principal QA (`principal-qa`)** has **ZERO write access to production source code**; it writes End-User Test Plans in `.agents-dev/qa/` and executes live user-perspective verification via `/browser` and test runners.
   - Do NOT edit `system-rules.md`, `.agents/agents/`, or `.agents/skills/` unless asked (Exemption: `lead-producer` may propose and scaffold a new `.agents/agents/principal-*.md` during Step 1 if a vision requires a missing discipline and the user approves).
2. **8-Step Studio Orchestration Loop (MANDATORY)**:
   - **Step 1 (Vision & Single-Agent Phase Plan)**: User gives vision to `lead-producer`. `lead-producer` asks clarifying questions via the `ask_question` modal and writes `.agents-dev/plans/plan-<slug>.md` with sequential phases. Each phase assigns **1 sub-agent** and explicit **Allowed File Globs**. `lead-producer` pauses for user approval.
   - **Step 2 (Sequential Phase Dispatch)**: After approval, `lead-producer` writes the phase's allowed globs to `.agents-dev/active-lock.json` and dispatches Phase $N$ via `invoke_subagent`.
   - **Step 3 (Boundary Audit & End-User Change Brief)**: The sub-agent completes its work (leaving changes uncommitted) and returns a mandatory **End-User Change Brief** (*1. What changed in the end product, 2. Exact user steps/clicks to trigger it, 3. Expected visual/functional behavior, 4. Files touched*). `lead-producer` runs `git status --porcelain` / `git diff --name-only` to verify zero out-of-bounds files were touched, marks the phase complete, and proceeds to Phase $N+1$.
   - **Step 4 (Holistic End-User QA & Bug Tracker)**: Once all phases are complete, `lead-producer` hands the plan and all End-User Change Briefs to `principal-qa`. `principal-qa` writes `.agents-dev/qa/test-plan-<slug>.md` and tests the live app from the **end user's perspective** using `/browser` (clicking buttons, testing end-to-end feature flows, checking Desktop/Laptop/Mobile screen resolutions, verifying UI elements aren't broken/missing/overlapping/off-screen, and checking console errors). Any defects are returned to `lead-producer`, who logs them in `.agents-dev/plans/bugs-<slug>.md` with an assigned `principal-*` owner and `Attempt (0/3)`.
   - **Step 5 (Serial Bug Resolution)**: `lead-producer` unlocks and dispatches bugs **one at a time** to the assigned sub-agent until claimed fixed.
   - **Step 6 (QA Regression Verification)**: `lead-producer` updates `principal-qa`, who creates/updates test cases and re-verifies fixes in the live product.
   - **Step 7 (Convergence & 3-Strike Circuit Breaker)**: Repeat Steps 5–6 until all tests pass and all bugs are closed. **Circuit Breaker**: If any bug fails QA verification **3 times** (or the QA loop hits 3 full rounds without converging), `lead-producer` immediately halts sub-agent execution and escalates to the user.
   - **Step 8 (Uncommitted Final Delivery)**: `lead-producer` resets `.agents-dev/active-lock.json` to idle, leaves all changes **uncommitted** in the working tree, and notifies the user that the work is verified and ready for review.
3. **Guarded Uncommitted Git (CRITICAL)**: All phase and bug-fix changes MUST remain **uncommitted** in the working tree until the user manually commits after Step 8. Mutating git commands (`commit`, `push`, `reset`, `checkout`, `branch`, `merge`, `rebase`, `stash`, `clean`) are forbidden during agent execution (Exception: `lead-producer` reverting an unauthorized out-of-bounds file edit if required). Read-only `git status --porcelain` and `git diff` are mandatory for phase boundary audits.
4. **Start Orientation**: Read `.agents-dev/active-context.md`, `.agents-dev/active-lock.json`, and `.agents/rules/memory-index.md`; run `git status --porcelain`; load only task-relevant topic files from `.agents/memory/`.
5. **Terminal, Sandbox & Supply-Chain Guardrails (CRITICAL)**:
   - Write commands directly for `<detected shell>`; avoid wrapper subshells.
   - Try commands sandboxed first (`BypassSandbox: false`); follow documented `BypassSandbox: true` exceptions in `.agents/memory/feedback-*.md`.
   - Never touch protected files (`<list from Q6>` and `.git/`). Never install packages or mutate lockfiles without explicit user approval.
6. **Sensor Integrity & Anti-Reward Hacking (CRITICAL)**: Strictly forbid suppression directives (`@ts-ignore`, `@ts-expect-error`, `eslint-disable`, `# noqa`, `# type: ignore`, `#[allow(...)]`, `//nolint`, or `any` casts) to silence errors. Compiler/linter configs and test assertions are immutable during feature work.
7. **Cognitive Debt & Legibility Guardrails**: Prioritize domain legibility and maintainability over premature abstractions. Respect established repo patterns.
8. **Codebase Cleanliness**: Zero diagnostic/handoff markdown in source folders. All plans, QA test plans, and bug trackers live strictly in `.agents-dev/`. Scratch scripts live exclusively in `.agents-dev/scripts/scratch.<ext>` or `agent-scratch.<ext>`.
9. **Dual-Tier Completion Protocol**:
   - *Sub-Agent Phase/Bug Exit*: Run Q5 fast sensor gate -> verify zero out-of-bounds edits -> return mandatory **End-User Change Brief** -> yield to `lead-producer`.
   - *Lead Producer Final Exit (Step 8)*: Verify all phases + `principal-qa` `/browser` test plans + bug trackers are 100% green -> run Q5 full build sensor -> reset `.agents-dev/active-lock.json` -> kill any temporary QA dev server processes -> present final uncommitted summary to user.
10. **Layered Memory & Progressive Disclosure Protocol**:
    - Preserve Layers 1–7 (`system-rules.md` `< 24 KB`, `memory-index.md` `< 200` lines, topic files `< 10 KB` with `user-`/`feedback-`/`project-`/`reference-` prefixes, `.agents/agents/*.md`, `.agents/skills/*/SKILL.md`, `session-logs/`, `archive/`, and `.agents-dev/plans/` + `.agents-dev/qa/`).

#### 2. `.agents/rules/memory-index.md`
Initialize with `trigger: always_on` frontmatter (`< 150` chars/line, pointers only):
- `## Start of Session & Studio Governance`: `system-rules.md`, `feedback-git-safety.md`, `reference-studio-roster.md`, and `feedback-sandbox-verification.md` (if applicable).
- Custom architectural domain headings from Q6.
- `## Active Developer Context, Plans & QA (.agents-dev/)`: `active-context.md`, `active-lock.json`, `progress.md`, active `.agents-dev/plans/plan-*.md`, `bugs-*.md`, and `.agents-dev/qa/test-plan-*.md`.

#### 3. `.agents/hooks.json` & `.agents-dev/active-lock.json` (If Q3 selected Hook Guardrails)
1. Seed `.agents-dev/active-lock.json` with JSON fields `"activePhase": "idle"`, `"activeAgent": "lead-producer"`, and `"allowedGlobs": [".agents-dev/**", ".agents/memory/**", ".agents/agents/**"]`.
2. Create `.agents/hooks.json` with two `PreToolUse` matchers:
   - **Matcher 1 (`run_command`)**: Blocks mutating git commands (`git (commit|push|reset|rebase|merge|stash|clean|branch)`) with `{"decision":"deny","reason":"Guarded Studio Git: leave all changes uncommitted for user review after Step 8."}`.
   - **Matcher 2 (`write_to_file|replace_file_content|multi_replace_file_content`)**: Reads `.agents-dev/active-lock.json` and checks if the target file path matches `allowedGlobs` (always allowing `.agents-dev/**` and `.agents/memory/**`). If the target file is outside `allowedGlobs`, outputs `{"decision":"deny","reason":"Studio Single-Writer Lock Violation: Target file is outside the active phase's allowedGlobs in .agents-dev/active-lock.json."}`.

---

### Step 6: Scaffold Studio Custom Agents (`.agents/agents/`) & Memory (`.agents/memory/`)

#### A. Fixed Studio Spine (`.agents/agents/lead-producer.md` & `principal-qa.md`)

1. **`.agents/agents/lead-producer.md`**:
   - **YAML Frontmatter Fields**:
     - `name: lead-producer`
     - `description: Primary Studio Orchestrator. Translates user vision into single-agent-per-phase plans, enforces file-boundary locks, coordinates Principal specialists sequentially, and manages the Principal QA verification and bug-triage loop.`
     - `mainAgent: true`
     - `subagent: false`
     - `tools: [ask_question, invoke_subagent, send_message, manage_subagents, define_subagent, view_file, list_dir, find_by_name, grep_search, run_command, write_to_file, replace_file_content]`
   - **System Instructions**:
     - Always use `ask_question` (interactive click-to-respond modal) when asking the user clarifying questions in Step 1 or escalating a 3-Strike Circuit Breaker.
     - Never edit production source code directly. Only write to `.agents-dev/**`, `.agents/memory/**`, and (when approved in Step 1) `.agents/agents/**`.
     - Follow the 8-Step Studio Loop strictly: (1) Vision Intake & Single-Agent Phase Plan in `.agents-dev/plans/plan-<slug>.md` with explicit Allowed File Globs per phase -> wait for user approval; (2) Update `.agents-dev/active-lock.json` and dispatch Phase $N$ to a single specialist via `invoke_subagent` with `workspace: inherit`; (3) Require the **End-User Change Brief** from the specialist, verify via `git status --porcelain` & `git diff --name-only` that only allowed files changed, and mark Phase $N$ complete; (4) When all phases finish, invoke `principal-qa` with all End-User Change Briefs, then log any reported defects in `.agents-dev/plans/bugs-<slug>.md` with assigned specialist and `Attempt (0/3)`; (5) Dispatch bugs one at a time to the assigned specialist; (6) Re-invoke `principal-qa` to verify fixes; (7) Repeat Steps 5–6 until zero bugs remain, halting immediately if any bug fails **3 times**; (8) Reset `.agents-dev/active-lock.json` to idle and notify the user that all changes are verified and ready (uncommitted) for review.

2. **`.agents/agents/principal-qa.md`**:
   - **YAML Frontmatter Fields**:
     - `name: principal-qa`
     - `description: Principal QA Verifier. Builds end-user test plans from specialist handoff briefs and executes live interactive user-perspective testing (/browser clicks, E2E flows, multi-resolution viewport checks, off-screen/broken UI audits).`
     - `mainAgent: false`
     - `subagent: true`
     - `tools: [view_file, list_dir, find_by_name, grep_search, run_command, write_to_file, replace_file_content]`
   - **System Instructions**:
     - Never modify production source files. Only write test plans and QA verification reports inside `.agents-dev/qa/test-plan-<slug>.md`.
     - In Step 4, ingest the Multi-Phase Plan and every specialist's **End-User Change Brief**. Understand exactly what each change does to the end product.
     - Generate an **End-User Test Plan** that tests the feature from the **END USER'S perspective** and execute it against the live application (using `/browser` / Playwright / DOM inspection):
       1. **Interactive Controls & E2E Flows**: Click buttons, navigate screens, and test the new feature end-to-end.
       2. **Resolution & Viewport Matrix**: Test target viewports (`1920x1080` Desktop, `1366x768` Laptop, `390x844` Mobile or project-specific resolutions from Q5).
       3. **Visual & Bounding-Box Integrity**: Verify UI elements are visible, properly aligned, not overlapping, and not clipped off-screen (`getBoundingClientRect()` within viewport bounds).
       4. **Runtime Cleanliness**: Confirm zero uncaught console errors or failed network/asset requests.
     - Return a structured Pass/Fail report to `lead-producer` with exact reproduction steps and responsible domain for any failed check.

#### B. Dynamic Specialist Bench (`.agents/agents/principal-*.md`)
For each specialist selected in **Q4**, generate `.agents/agents/principal-<role>.md`:
- **YAML Frontmatter Fields**: `name: principal-<role>`, `description: <role summary>`, `mainAgent: false`, `subagent: true`, and `tools: [view_file, list_dir, find_by_name, grep_search, write_to_file, replace_file_content, multi_replace_file_content, run_command]` (exclude `invoke_subagent` so specialists cannot spawn subagents).
- **System Instructions**:
  - Specify the specialist's domain expertise and default **Allowed Directory Globs** (from Q4).
  - Enforce that the agent may ONLY modify files listed in the active phase's Allowed File Globs, must keep all edits **uncommitted**, must run Q5's fast verification sensor before finishing, and must end its response with the structured **End-User Change Brief** (*User-Facing Change*, *How to Trigger/Test in UI*, *Expected Visual/Functional State*, *Modified Files*).

#### C. Initialize Memory Files (`.agents/memory/`)
1. **`reference-studio-roster.md`**: Document the repo's active `lead-producer`, `principal-qa`, and `principal-*` specialist bench along with their default directory ownership globs.
2. **`feedback-git-safety.md`**: Record uncommitted working-tree rules, `active-lock.json` protocol, and scratch paths.
3. **`feedback-sandbox-verification.md`** & **`project-current-milestones.md`**: Seed from Q5/Q6.
4. **`archive/README.md` & `session-logs/README.md`**: Standard overflow and archival tables.

---

### Step 7: Create End-of-Session Skill (`.agents/skills/wrapup/SKILL.md`)
Write `.agents/skills/wrapup/SKILL.md` (`name: wrapup`):
1. **Hygiene, Lock Reset & Sensor Validation**: Reset `.agents-dev/active-lock.json` to `idle`; review `git status`/`git diff`; run Q5 verification sensors; kill any leftover dev-server or browser test processes.
2. **Docs-as-Code & Memory Ratchet**: Update docs if needed; record any QA loop deadlocks, 3-strike triggers, or boundary lock lessons in `.agents/memory/feedback-*.md`; sync `memory-index.md`.
3. **Sync & Archive Studio Plans, QA Reports & Bug Trackers**: When a feature plan is verified complete in Step 8, archive `.agents-dev/plans/plan-<slug>.md` and `bugs-<slug>.md` to `.agents-dev/plans/archive/`, and move `.agents-dev/qa/test-plan-<slug>.md` to `.agents-dev/qa/archive/`. Update `.agents-dev/active-context.md` (`< 30` lines) and `.agents-dev/progress.md`.
4. **Next Milestone Selection (`ask_question`)**: Invoke `ask_question` modal with the next pending milestone options and print `git status` for manual IDE staging/commits.

---

### Step 8: Conditionally Create Audit Skill (`.agents/skills/sanitize-codebase/SKILL.md`)
*Execute this step ONLY if the user selected one of the `Yes` options in Q2. If the user selected `No`, skip Step 8 completely.*
1. **`.agents-dev/sanitize-rules.json`** *(Only if Q2 selected Full Clean-Room PII Registry)*: Scaffold local gitignored PII replacement rules (`piiTerms` and `mappings`).
2. **`.agents/skills/sanitize-codebase/SKILL.md` (`name: sanitize-codebase`)**:
   - **Phase 1 (Radar Baseline)**: Run Q5 sensors; inspect dead exports; run PII scan (if enabled); **Studio Governance Hygiene Audit**: verify `.agents/rules/*.md` `< 24 KB`, `.agents/agents/*.md` valid frontmatter and tool boundaries (`lead-producer` has `ask_question` and `invoke_subagent`; specialists lack `invoke_subagent`), `.agents-dev/active-lock.json` is not stuck in an active lock, `memory-index.md` lines `< 150` chars, and no unarchived completed plans/bug trackers.
   - **Phase 2 (Triage Table + `ask_question` Approval)**: Write `.agents-dev/sanitize/sanitize_handoff_YYYY-MM-DD_HH-MM.md` and invoke `ask_question` modal for approval.
   - **Phase 3 (Atomic Execution)**: Apply approved slices, re-verify sensors, leave uncommitted, and print `git status`.

---

### Step 9: Initialize Local Session Context (`.agents-dev/`) & Clean Up Legacy Workflows
1. **`active-context.md`**: Current date (`YYYY-MM-DD`), active primary agent (`lead-producer`), studio roster summary, and links to active plan/QA/bug docs (`< 30` lines).
2. **`active-lock.json`**: Initialized to `idle` (`lead-producer` only).
3. **`progress.md`** & **`scripts/scratch.<ext>`**: Seed initial bootstrap entry and clean scratchpad.
4. **Legacy `.agents/workflows/` Cleanup**: Remove any migrated `.agents/workflows/` files and empty directory.

---

### Step 10: Verification & Clean Handoff
1. Run `git check-ignore -v .agents-dev/ agent-scratch.<ext>` to confirm `.agents-dev/` (plans, QA reports, bug trackers, and `active-lock.json`) is gitignored.
2. Verify `.agents/agents/lead-producer.md`, `.agents/agents/principal-qa.md`, and all selected `.agents/agents/principal-*.md` files have valid YAML frontmatter, and `.agents/rules/*.md` are `< 24 KB`.
3. Run `git status`, list all scaffolded studio agents and governance files in chat, and instruct the user to select **`lead-producer`** as their active agent in Antigravity to begin pitching their first feature vision.
4. **STOP execution immediately.** Leave all changes uncommitted for user review.
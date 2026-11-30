# Feature board

Maps each day of the plan to the decisions that specify it and to what is built in this repo. Source of the task list: the "Daily plan" sheet of `FitSphere Coach (web).xlsx`. "Status in the sheet" is the owner's; "Built here" says only what exists in the repo and passes its tests, because the owner marks a task Done after the manual test.

Days: D01, D02, D03, D04, D05, D06, D07, D08, D09, D10 (44 tasks). Decisions are in `docs/DECISIONS.md`; each `CW-ADR-NNN` is `docs/adr/CW-ADR-NNN-*.md`.

## D01 · Repo and tooling

Specs: CW-ADR-006, CW-ADR-007, CW-ADR-015, CW-ADR-016

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D01.1 | Monorepo: apps/web (Next.js + TypeScript), apps/api (Fastify + TypeScript), packages/shared (zod). Workspaces, strict tsconfig, ESLint, Prettier. | Shared | 2.5 | — | Done | `package.json`, `api/package.json`, `eslint.config.js`, `tsconfig.app.json` |
| D01.2 | Spec-driven scaffold: CLAUDE.md, .claude/rules, docs tree, /feature-* commands. | Shared | 2 | D01.1 | Done | `CLAUDE.md`, `docs/DECISIONS.md` |
| D01.3 | ADRs: web stack, hosting, branching and release. | Shared | 1 | D01.2 | Done | `docs/adr/CW-ADR-006-frontend-react-vite-typescript.md`, `docs/adr/CW-ADR-007-hosting-and-cicd.md` |
| D01.4 | GitHub: protected main, PR template, CI (lint, typecheck, test, build). | Shared | 1.5 | D01.1 | Done | none in this repo |
| D01.5 | Local Supabase, .env.example, secrets out of git, DB check script. | Shared | 1 | D01.1 | Done | `.env.example`, `api/.env.example`, `.gitignore` |

## D02 · Database, design system, shell

Specs: CW-ADR-025, CW-ADR-028, CW-ADR-008, CW-ADR-018

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D02.1 | Database design v1 for most tables: teams, members, invites, client links and settings, tags, exercises, programs, workouts, calendar entries, plan... | Shared | 2 | D01 | Done | `docs/data-model.md`, `api/scripts/erd.mjs`, `api/test/migrations.test.mjs` |
| D02.2 | Create the tables in schema coach (Supabase migration), with keys, indexes and cascades. | Shared | 1 | D02.1 | In progress | `api/migrations/0001_schema_and_roles.sql`, `api/migrations/0010_member_profiles_and_invites.sql`, `api/test/migrations.test.mjs` |
| D02.3 | Style A tokens (light and dark), Manrope, theme setting; base components and overlays (modal, drawer, menu, toast with undo). | Shared | 2 | D01.1 | In progress | `src/styles/index.css`, `src/features/dev/ui-gallery.tsx`, `src/styles/contrast.test.ts`, `src/features/dev/ui-gallery.test.tsx` |
| D02.4 | App shell: sidebar (gym switcher, 4 tabs with counts, Library, notifications, profile), all routes, typed API client, loading / empty / error states. | Shared | 2 | D02.3 | In progress | `src/components/app-shell.tsx`, `src/routes/_app.tsx`, `src/components/notifications-panel.tsx`, `src/components/app-shell.test.tsx` |
| D02.5 | Feature board in docs mapping days to spec IDs. | Shared | 1 | D01.2 | In progress | `docs/FEATURE_BOARD.md` |

## D03 · Auth, team, coach invites

Specs: CW-ADR-022, CW-ADR-020, CW-ADR-028

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D03.1 | Auth API: verify Supabase JWT, GET /v1/me, role guards (head_coach, coach, platform_admin), error codes, rate limit, safe logs. | Shared | 1.5 | D02.4 | Done | `api/src/auth.ts`, `api/src/app.ts`, `api/test/api.test.ts` |
| D03.2 | Sign-in screens: sign up (18+, terms), email code, log in, forgot / reset, log out, all error states. | Shared | 1.5 | D03.1 | To do | `src/features/auth/auth-service.ts`, `src/features/auth/login-page.tsx`, `src/features/auth/auth-pages.test.tsx` |
| D03.3 | Name your team (user becomes head coach), first-visit dashboard steps, role-based UI. | Dashboard | 1.5 | D03.2 | To do | `src/features/auth/welcome-page.tsx`, `src/routes/_app.tsx`, `api/src/routes/team.ts` |
| D03.4 | Settings page: name, photo, theme, units, time zone, change password. | Shared | 1 | D03.3 | To do | `src/features/settings/settings-page.tsx`, `api/src/routes/settings.ts`, `api/test/settings.test.ts` |
| D03.5 | Coach invites: API (7-day expiry, 20 a day, resend, cancel), Add coach modal, accept by email link or in-app pending invite, email template. | Coaches | 2.5 | D03.3 | To do | `api/src/routes/invitations.ts`, `src/features/coaches/coaches-page.tsx`, `src/features/invitations/accept-invite-page.tsx`, `api/test/invitations.test.ts` |

## D04 · Coaches and clients

Specs: CW-ADR-020, CW-ADR-025, CW-ADR-011, CW-ADR-012

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D04.1 | Compliance module: training and nutrition % (7/30/90 days), streaks, touchpoint this week, next due; summary endpoint; formulas in spec. | Clients | 2 | D02.2 | To do | spec and formulas drafted, waiting for owner approval, no code yet: `docs/specs/D04.1-compliance-module.md`, `docs/adr/CW-ADR-029-compliance-streak-touchpoint-formulas.md` |
| D04.2 | Coaches page: API with stats, list and split view, row menus (deactivate with client reassignment, make head coach, move client, resend / cancel in... | Coaches | 2.5 | D04.1, D03.5 | Built, awaiting your test | `api/src/routes/coaches.ts`, `api/migrations/0011_client_names_view.sql`, `src/features/coaches/coaches-page.tsx`, `src/features/coaches/coach-dialogs.tsx`, `api/test/coaches.test.ts`, `src/features/coaches/coach-clients.test.tsx` |
| D04.3 | Client invites: API, Add client modal, coaching services modal, dev-only 'simulate accept' switch. | Clients | 2 | D03.5 | To do | not started |
| D04.4 | Clients list: API with filters, search, sort, pagination; cards (minimal + Details), list view, filter panel, tiles, load more on scroll. | Clients | 1.5 | D04.1, D04.3 | To do | not started |

## D05 · Clients, library, workout API

Specs: CW-ADR-026, CW-ADR-009, CW-ADR-011

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D05.1 | Tags (manage, add to client), export CSV with column picker and audit row, archive / restore, move to coach, Invited and Archived tabs. | Clients | 2 | D04.4 | To do | not started |
| D05.2 | Client page: black header, section tabs (later ones 'Coming soon'), profile and settings tab, private notes with pin. | Clients | 2 | D04.1 | To do | not started |
| D05.3 | Exercise library: search API (pattern, equipment, name, close match), custom exercises, Library page, exercise picker. | Shared | 2 | D02.2 | To do | not started |
| D05.4 | Workout schema (blocks, letters, supersets, prescription) and calendar entries API (create, update, delete, move, copy, rest day) with permission t... | Clients | 2 | D05.3 | To do | not started |

## D06 · Client calendar

Specs: CW-ADR-021, CW-ADR-009, CW-ADR-010

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D06.1 | Calendar: vertical day columns, statuses (done, missed, due, planned, rest), today, continuous week scroll, ‹ › Today, week summary, Training / Hab... | Clients | 2.5 | D05.4 | To do | not started |
| D06.2 | Inline workout editor: title, coach note (text + video), warm-up, exercises via picker, prescription, conditioning, cool-down, supersets, reorder. | Clients | 3 | D06.1 | To do | not started |
| D06.3 | Empty-day add menu (Workout / Enter, Rest day, Program, Paste); hover toolbar (edit, move, copy, delete with undo, select); copy day and week; keyb... | Clients | 2 | D06.2 | To do | not started |
| D06.4 | Calendar setting: how far ahead the client can see. | Clients | 0.5 | D06.1 | To do | not started |

## D07 · Drawer, conversation, history

Specs: CW-ADR-013, CW-ADR-027, CW-ADR-026

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D07.1 | Workout drawer: results API (read-only trainee data), sets vs plan, client notes and video, prev / next, deep link. | Clients | 2.5 | D06 | To do | not started |
| D07.2 | Conversation: comments, private notes, reactions, composer (emoji, attach, video, voice); each logs a touchpoint. | Clients | 2 | D07.1 | To do | not started |
| D07.3 | Notifications: created on client activity, bell panel, mark all as read. | Shared | 1 | D07.2 | To do | not started |
| D07.4 | Exercise history search: close match / exact switch, Exercise history, Workouts and Metrics tabs (best set, estimated 1RM, sessions, top-weight cha... | Clients | 2.5 | D07.1 | To do | not started |

## D08 · Plans, habits, programs

Specs: CW-ADR-019, CW-ADR-009

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D08.1 | Plans: API, Plans drawer, Add plan form (dates or length, notes, daily plan), orange underline and coach-only notes on the calendar. | Clients | 2 | D06.1 | To do | not started |
| D08.2 | Habits: API (target, range, unit, reminder, repeat), Habits view of the calendar, habit form, results. | Clients | 2 | D06.1 | To do | not started |
| D08.3 | Programs: API, Programs page (cards, filters, templates toggle), Add program modal, 3 FitSphere templates with 'Use a copy'. | Programs | 1.5 | D05.4 | To do | not started |
| D08.4 | Program builder: week tabs, add and copy week, Day 1–7 columns reusing the editor, program settings, Live variant. | Programs | 2.5 | D08.3, D06.3 | To do | not started |

## D09 · Assign and dashboard

Specs: CW-ADR-019, CW-ADR-012

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D09.1 | Assign program: API creating calendar entries (replace or keep on conflict), Assign modal, Clients on this program, sync changes to future unedited... | Programs | 2.5 | D08.4 | To do | not started |
| D09.2 | Needs attention: alert rules and snooze API, dashboard tiles, list with filters and expand, row menu, 'Showing' coach switcher. | Dashboard | 2.5 | D04.1, D08.1 | To do | not started |
| D09.3 | Rest of the dashboard: tasks (manual and automatic) with Add task, live feed with expandable items, touchpoints card and goal setting. | Dashboard | 3 | D07.2, D09.2 | To do | not started |

## D10 · Admin, hardening, release

Specs: CW-ADR-007, CW-ADR-014, CW-ADR-015, CW-ADR-017

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D10.1 | Super Admin: platform admin guard, /admin area, gyms list, suspend / reactivate, limits, stats, audit viewer (no trainee data). | Super Admin | 2.5 | D03.1 | To do | not started |
| D10.2 | Security review by the reviewer agent (access on every endpoint, IDOR, rate limits, secrets); fix Critical and High. | Shared | 1.5 | All | To do | not started |
| D10.3 | Accessibility and performance pass: keyboard, contrast, labels; 200-client list under 2 s. | Shared | 1.5 | All | To do | not started |
| D10.4 | Staging deploy of web and API, migrations from CI on merge. | Shared | 1 | D10.2 | To do | not started |
| D10.5 | Playwright smoke tests: sign up, invite coach, add client, build workout, assign program, comment on a result. | Shared | 1 | D10.4 | To do | not started |
| D10.6 | Release notes, demo script, handover. | Shared | 0.5 | D10.5 | To do | not started |

## How to read this

- 14 of 44 tasks have code in the repo. Every task in the sheet has an entry here, and every day has its specs.
- D01 is marked Done in the sheet, but this repo is Vite + React with the API in `api/` (not the Next.js monorepo the rows describe), has no `.claude/rules` or `/feature-*` commands, no CI workflow and no `db:check` script. Check whether those were done elsewhere.
- A task moves to Done in the sheet after the manual test in its "Manual unit test (you)" column.
- To refresh this file after the sheet changes, regenerate it from the sheet and review the diff.

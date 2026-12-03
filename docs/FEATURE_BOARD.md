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
| D03.3 | Name your team (user becomes head coach), first-visit dashboard steps, role-based UI. | Dashboard | 1.5 | D03.2 | To do | built, awaiting your test. `src/features/auth/welcome-page.tsx`, `src/routes/_app.tsx`, `api/src/routes/team.ts`; first-visit steps on the Dashboard (design "01b" F, head coach with no clients yet): `src/features/dashboard/first-visit-steps.tsx`, tested in `src/features/dashboard/dashboard.test.tsx` and `src/features/auth/auth-pages.test.tsx` (role kept after a refresh). |
| D03.4 | Settings page: name, photo, theme, units, time zone, change password. | Shared | 1 | D03.3 | To do | `src/features/settings/settings-page.tsx`, `api/src/routes/settings.ts`, `api/test/settings.test.ts` |
| D03.5 | Coach invites: API (7-day expiry, 20 a day, resend, cancel), Add coach modal, accept by email link or in-app pending invite, email template. | Coaches | 2.5 | D03.3 | To do | `api/src/routes/invitations.ts`, `src/features/coaches/coaches-page.tsx`, `src/features/invitations/accept-invite-page.tsx`, `api/test/invitations.test.ts` |

## D04 · Coaches and clients

Specs: CW-ADR-020, CW-ADR-025, CW-ADR-011, CW-ADR-012

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D04.1 | Compliance module: training and nutrition % (7/30/90 days), streaks, touchpoint this week, next due; summary endpoint; formulas in spec. | Clients | 2 | D02.2 | In progress | formulas authorised by the user on 30 Nov 2026 (ADR still Proposed). Built: the pure module `api/src/compliance/` (`api/test/compliance.test.ts`, 38 tests, AC-CMP-01 to 15 and 19 to 23) and `GET /v1/coach/clients/:id/summary` (`api/src/routes/client-summary.ts`, `api/test/client-summary.test.ts`, 12 tests: AC-CMP-14 to 18). Also on the list: `api/src/compliance/needs.ts`, `api/src/routes/clients.ts` (`GET /v1/coach/clients/overview`), `api/test/client-list-compliance.test.ts`. Not built yet: the Playwright test. Needs definitions are a proposal in the spec (4c) Not complete until you pass the manual tests: `docs/specs/D04.1-compliance-module.md` |
| D04.2 | Coaches page: API with stats, list and split view, row menus (deactivate with client reassignment, make head coach, move client, resend / cancel in... | Coaches | 2.5 | D04.1, D03.5 | Built, awaiting your test | `api/src/routes/coaches.ts`, `api/migrations/0011_client_names_view.sql`, `src/features/coaches/coaches-page.tsx`, `src/features/coaches/coach-dialogs.tsx`, `api/test/coaches.test.ts`, `src/features/coaches/coach-clients.test.tsx` Also (30 Nov, on the user's request): an Active / Deactivated filter on the Coaches page, starting on Active: `GET /v1/coach/coaches?status=deactivated` (`api/migrations/0016_deactivated_members.sql`, `api/test/coaches-deactivated.test.ts`), shown read-only with the day they left. This filter is not on the canvas board: to add there. Also: each coach's invited clients (pending or expired invitations) are listed under their clients (`GET /v1/coach/coaches/:userId/invited-clients`, `api/src/routes/coach-invited-clients.ts`, `api/test/coach-invited-clients.test.ts`, `InvitedClients` in `coaches-page.tsx`). Not on the canvas board either. 2 Dec 2026: acceptance criteria AC-COA-01 to 09 written (`docs/specs/days/D04-coaches-and-clients.md`, 🟡 Proposed) and Playwright tests added for add coach, move client and deactivate coach (`e2e/coaches.spec.ts`). Per-coach compliance numbers still show a dash until CQ-30 is decided. |
| D04.3 | Client invites: API, Add client modal, coaching services modal, dev-only 'simulate accept' switch. | Clients | 2 | D03.5 | Built, awaiting your test | slices 4a to 4e, all of D04.3 (API: create, resend, cancel, Invited list, counts; web: Invited view, counts, Resend and Cancel in the row menu: `src/features/clients/invited-card.tsx`, `invitation-dialogs.tsx`, `clients-container.tsx`; Add client dialog: `add-client-dialog.tsx`, `add-client-schema.ts`, `src/components/ui/switch.tsx`): `api/migrations/0012_client_invites.sql`, `api/src/invites.ts`, `api/src/routes/client-invitations.ts`, `api/src/routes/clients.ts`, `api/test/client-invitations.test.ts`; 4e: `api/src/routes/client-services.ts`, `src/features/clients/client-services-dialog.tsx`, `service-switches.tsx`, `api/test/client-services.test.ts`; 4d: `api/migrations/0013_accept_client_invitation.sql`, `api/dev/simulated-accept.sql`, `api/test/client-invitations-accept.test.ts`): `docs/specs/D04.3-client-invites.md` |
| D04.4 | Clients list: API with filters, search, sort, pagination; cards (minimal + Details), list view, filter panel, tiles, load more on scroll. | Clients | 1.5 | D04.1, D04.3 | In progress | partly built, not complete. Built: list API with search, status, coach and tag filters, 9 per page; cards with Details; list view; filter panel; load more on scroll; Invited view; counts; loading, empty and error states (`src/features/clients/`, `api/src/routes/clients.ts`, `api/test/clients.test.ts`). Also built: compliance on cards, rows and tiles, the Needs filters with counts (`api/src/routes/clients.ts`, `src/features/clients/client-mapper.ts`, `clients-tiles.tsx`). Still to do: Playwright tests are written (`e2e/`, `npm run test:e2e`, against a stand-in API) and the sort control is built; still to do: your manual test at 768, 1024, 1280 and 1440 px. Not complete until you pass the manual tests |

## D05 · Clients, library, workout API

Specs: CW-ADR-026, CW-ADR-009, CW-ADR-011

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D05.1 | Tags (manage, add to client), export CSV with column picker and audit row, archive / restore, move to coach, Invited and Archived tabs. | Clients | 2 | D04.4 | Built, awaiting your test | built 30 Nov 2026 on the user's request; decisions CW-D-34 / `docs/adr/CW-ADR-034-client-tags-archive-export.md` are 🟡 Proposed. API: `api/src/routes/client-tags.ts` (create, rename and delete a tag, set a client's tags), `client-archive.ts` (archive, restore), `client-export.ts` (export all as CSV, audit row for a browser export), `client-access.ts`, `api/test/client-d05.test.ts`. Web: `src/features/clients/manage-tags-dialog.tsx`, `client-tags-dialog.tsx`, `tag-picker.tsx`, `export-dialog.tsx`, `export-csv.ts`, `archive-dialogs.tsx`, `client-queries.ts`, menu and header wired in `client-menu.tsx`, `clients-header.tsx`, `clients-container.tsx`; tests `clients-d05.test.tsx`, `export-csv.test.ts`. Move to coach and the Invited and Archived views were already built (D04.2, D04.3, D04.4). Not on a canvas board (built in the style of Add client; to compare): the Manage tags, Edit tags, Export, Archive and Restore dialogs. Not built: exporting only selected rows (the list has no row selection yet), so the dialog offers the clients on screen or all that match the filters. Manual test: `docs/MANUAL_TESTS_D05.md`. |
| D05.2 | Client page: black header, section tabs (later ones 'Coming soon'), profile and settings tab, private notes with pin. | Clients | 2 | D04.1 | Built, awaiting your test | built 30 Nov 2026 on the user's request from canvas board `ClientCalendar2` (light); decisions CW-D-35 / `docs/adr/CW-ADR-035-client-page-and-private-notes.md` are 🟡 Proposed. API: `api/migrations/0017_client_notes.sql`, `api/src/routes/client-detail.ts` (`GET /v1/coach/clients/:id`), `client-notes.ts` (list, add, edit, pin, delete), `api/test/client-d05.test.ts`. Web: `src/features/clients/client-page.tsx` (black header, ten tabs), `client-page-tabs.ts`, `client-profile-tab.tsx`, `client-notes-tab.tsx`, `client-soon-tab.tsx`; routes `src/routes/_app/clients.$clientId.tsx` (layout), `.index`, `.calendar`, `.profile`, `.notes`, `.$tab`; tests `client-page.test.tsx`, `clients-routes.test.tsx`. Decided here (to confirm): private notes sit in the 'Check-ins and notes' tab (check-ins say Coming soon); Calendar, Progress, Targets, Food log, Goals, Training days, Equipment and Files say Coming soon; no Message or Assign program button (chat and programs are not built). Manual test: `docs/MANUAL_TESTS_D05.md`. |
| D05.3 | Exercise library: search API (pattern, equipment, name, close match), custom exercises, Library page, exercise picker. | Shared | 2 | D02.2 | To do | Partly built 1 Dec 2026 as Programs slice P2 (`docs/specs/D08-programs.md` section 5): search API with close match, equipment and the gym's movement patterns (`api/src/routes/exercises.ts`, `api/src/workouts/exercise-search.ts`, `api/test/exercises.test.ts`) and the exercise picker (`src/features/workouts/exercise-picker.tsx`). Not built (Clients-tab developer): custom exercises and the Library page. |
| D05.4 | Workout schema (blocks, letters, supersets, prescription) and calendar entries API (create, update, delete, move, copy, rest day) with permission t... | Clients | 2 | D05.3 | To do | Built 1 Dec 2026 as Programs slice P2, awaiting your test: workout content (`api/src/workouts/content.ts`) and the calendar workouts API with Publish, held changes, soft delete and the per-client plan version (`api/src/routes/calendar.ts`, migration 0018, `api/test/calendar.test.ts`). Decision CW-D-37 🟡 Proposed. |

## D06 · Client calendar

Specs: CW-ADR-021, CW-ADR-009, CW-ADR-010

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D06.1 | Calendar: vertical day columns, statuses (done, missed, due, planned, rest), today, continuous week scroll, ‹ › Today, week summary, Training / Hab... | Clients | 2.5 | D05.4 | In progress | Slices 1 to 3 built, awaiting your test: calendar API (read only, `GET /v1/coach/clients/:id/calendar`) and the view in the client's Calendar tab (weeks, day cards, statuses, exercises, continuous scroll that loads 2 weeks at each end, ‹ › and Today). Still to do: Training / Habits switch (D08.2), add / move / copy / delete (D06.3). |
| D06.2 | Inline workout editor: title, coach note (text + video), warm-up, exercises via picker, prescription, conditioning, cool-down, supersets, reorder. | Clients | 3 | D06.1 | To do | Editor component built 1 Dec 2026 as Programs slice P2 (`src/features/workouts/workout-editor.tsx`, preview at `/dev-workout`); the calendar developer mounts it in the calendar. Coach note video: with the calendar (owner, 1 Dec 2026). |
| D06.3 | Empty-day add menu (Workout / Enter, Rest day, Program, Paste); hover toolbar (edit, move, copy, delete with undo, select); copy day and week; keyb... | Clients | 2 | D06.2 | To do | not started |
| D06.4 | Calendar setting: how far ahead the client can see. | Clients | 0.5 | D06.1 | To do | not started |

## D07 · Drawer, conversation, history

Specs: CW-ADR-013, CW-ADR-027, CW-ADR-026

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D07.1 | Workout drawer: results API (read-only trainee data), sets vs plan, client notes and video, prev / next, deep link. | Clients | 2.5 | D06 | To do | not started |
| D07.2 | Conversation: comments, private notes, reactions, composer (emoji, attach, video, voice); each logs a touchpoint. | Clients | 2 | D07.1 | To do | not started |
| D07.3 | Notifications: created on client activity, bell panel, mark all as read. | Shared | 1 | D07.2 | To do | not started |
| D07.4 | Exercise history search: close match / exact switch, Exercise history, Workouts and Metrics tabs (best set, estimated 1RM, sessions, top-weight cha... | Clients | 2.5 | D07.1 | Built, awaiting your test | Built 2 Dec 2026 on the user's request, on CW-D-26 (🟡 Proposed), board 02c "History icon on an exercise opens search": API `GET /v1/coach/clients/:clientId/exercise-history?q&exact&tab&limit&offset` (`api/src/routes/exercise-history.ts`, `api/test/exercise-history.test.ts`): close match by default with the board's typo rule and abbreviations, Exact match switch, counts for the three tabs and a page of the tab asked for, metrics with Epley 1-rep max. Web: History icon on each exercise of the workout drawer opens the dialog (`src/features/calendar/exercise-history-dialog.tsx`, `exercise-history.ts`, tests with axe). Differs from CW-ADR-026 (to confirm): matching in API code, not `pg_trgm`; latest 1000 logged workouts; no prescription line or exercise letter (the phone does not send the plan item). Not built: Playwright test, a blank-search entry point. |

## D08 · Plans, habits, programs

Specs: CW-ADR-019, CW-ADR-009

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D08.1 | Plans: API, Plans drawer, Add plan form (dates or length, notes, daily plan), orange underline and coach-only notes on the calendar. | Clients | 2 | D06.1 | To do | not started |
| D08.2 | Habits: API (target, range, unit, reminder, repeat), habit add / edit / move / copy / delete in the calendar, results. | Clients | 2 | D06.1 | Built, awaiting your test | API built 2 Dec 2026 on the user's approval of board 02g (decision CW-D-42, 🟡 Proposed): `api/src/routes/habits.ts` (`GET`, `POST`, `PATCH`, copy and `DELETE` under `/v1/coach/clients/:clientId/habits`), `api/test/habits.test.ts`. Design: the 02d add menu plus Habit, the 02c drawer shell for assigning, habit cards in the day columns (boards 02g in the main canvas). Web screens built 2 Dec 2026, awaiting your test: Habit in the add menu, the Assign habit drawer (also Edit), habit cards in the day columns with Edit / Copy to… / Move to… / Delete (`src/features/calendar/habit-card.tsx`, `habit-drawer.tsx`, `habit-schema.ts`, `habit-blocks.ts`, `habits-context.ts`, `use-habits-state.ts`, `habits.test.tsx`, `habit-blocks.test.ts`). Results drawer built the same day (click a habit card, or View results in its menu: the week, current run, 30-day chart and what the client logged; `habit-results-drawer.tsx`, `habit-results.ts`, `habit-results.test.ts`). Not built: how the client app reads habits and gets reminders, reminder days (no column yet), a Playwright test. Open: the "met" rule and "unlogged = missed" are proposals. |
| D08.3 | Programs: API, Programs page (cards, filters, templates toggle), Add program modal, 3 FitSphere templates with 'Use a copy'. | Programs | 1.5 | D05.4 | To do | Built 1 Dec 2026 on the owner's approval of slice P1, awaiting your test. Decision CW-D-36 / `docs/adr/CW-ADR-036-programs.md` is 🟡 Proposed. Spec and criteria AC-PRG-01 to 22: `docs/specs/D08-programs.md`. API: `api/src/routes/programs.ts`, `api/test/programs.test.ts`. Web: `src/features/programs/`, `src/routes/_app/programs.index.tsx`, `programs.$programId.tsx`, `programs.test.tsx`. Playwright: `e2e/programs.spec.ts`. Owner, 2 Dec 2026: no FitSphere templates and no copying; every program is a gym program and can be assigned; the 6-Week Full-Body Hypertrophy program is a Test Gym program (`npm run seed:programs`). Needed nothing from D05.4. Manual test: `docs/MANUAL_TESTS_D08.md`. |
| D08.4 | Program builder: week tabs, add and copy week, Day 1–7 columns reusing the editor, program settings, Live variant. | Programs | 2.5 | D08.3, D06.3 | To do | Built 1 Dec 2026 (Programs slice P3), awaiting your test: `api/src/routes/program-builder.ts`, `src/features/programs/program-builder.tsx`, tests `api/test/program-builder.test.ts`, `program-builder.test.tsx`, `e2e/program-builder.spec.ts`. Standard and Live. Spec section 6 (AC-BLD-01 to 16). Manual test: `docs/MANUAL_TESTS_D08.md` section 6. |

## D09 · Assign and dashboard

Specs: CW-ADR-019, CW-ADR-012

| ID | Task | Tab | Hrs | Depends on | Status in the sheet | Built here |
|---|---|---|---|---|---|---|
| D09.1 | Assign program: API creating calendar entries (replace or keep on conflict), Assign modal, Clients on this program, sync changes to future unedited... | Programs | 2.5 | D08.4 | To do | Built 1 Dec 2026 (Programs slice P4), awaiting your test: `api/src/routes/program-assign.ts`, migration 0019 (not yet applied to the shared database), `src/features/programs/assign-dialogs.tsx`, tests `api/test/program-assign.test.ts`, `program-assign.test.tsx`, `e2e/program-assign.spec.ts`. Decision CW-D-38 🟡 Proposed. Program edits reach clients through Publish changes (Option A). Spec section 7 (AC-ASG-01 to 16). Manual test: `docs/MANUAL_TESTS_D08.md` section 7. |
| D09.2 | Needs attention: alert rules and snooze API, dashboard tiles, list with filters and expand, row menu, 'Showing' coach switcher. | Dashboard | 2.5 | D04.1, D08.1 | To do | built 1 Dec 2026, awaiting your test (`docs/MANUAL_TESTS_D09.md`). Rules CQ-31 approved by the product owner as relayed by the user; CW-D-39 / `docs/adr/CW-ADR-039-needs-attention-alert-rules-and-snooze.md` stays 🟡 Proposed until the owner's name and date are recorded. Rules: `api/src/compliance/alerts.ts` (`api/test/alerts.test.ts`); API: `api/src/routes/dashboard.ts` (`api/test/dashboard-alerts.test.ts`); web: `src/features/dashboard/`. "Plan ends soon" reads `coach.client_plans` directly; the D08.1 Plans API and drawer are not built, so plans exist only in the seed. Playwright test not written. |
| D09.3 | Rest of the dashboard: tasks (manual and automatic) with Add task, live feed with expandable items, touchpoints card and goal setting. | Dashboard | 3 | D07.2, D09.2 | To do | In progress. Decision CW-D-44 (🟡 Proposed). Spec and criteria AC-DSH-01 to 34: `docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md` (🟡 draft, awaiting the owner's agreement, REQ-009). Built 2 Dec 2026, awaiting your test: **S1** manual tasks (add, select and Mark as done, edit, delete with Undo): `api/src/routes/dashboard-tasks.ts`, `src/features/dashboard/todo-card.tsx`, `task-dialog.tsx`; **S2** touchpoint goal and week start, head coach only: `api/src/routes/gym-settings.ts`, `touchpoint-settings-dialog.tsx`; **S3** Live feed (meals; workouts with the type filter, timed by the D07.1 pairing, Unnati to confirm O4): `api/src/routes/dashboard-feed.ts`, `live-feed-card.tsx`; **5.6** same structure at every width, fixed card heights with auto-load, Needs attention shows clients with every ticked filter, Clear filters button (`api/src/routes/dashboard.ts`, `needs-attention-card.tsx`). Tests: `api/test/dashboard-tasks.test.ts`, `gym-settings.test.ts`, `dashboard-feed.test.ts`, `dashboard-alerts.test.ts`; `src/features/dashboard/*.test.tsx`; `e2e/dashboard.spec.ts` (not run here: Playwright browser not installed). Manual test: `docs/MANUAL_TESTS_D09.md` sections 7 to 16. Feed workouts: reactions and comments (S4, the calendar's WorkoutConversation) and "See sets and notes" (S5, the calendar's results drawer by deep link) built 2 Dec 2026. "Last contact" on the touchpoints card built 3 Dec 2026 (from the Clients list's `lastContactAt`). Fixes after manual testing (3 Dec 2026): feed conversation in a side panel (no sideways scrolling), "Touchpoints for this week" title, no duplicate "Open calendar" in Needs attention, Dashboard links mark "from Dashboard" for a back link. Not built: sets inside the feed row (O13, Unnati); "‹ Dashboard" back link on the client page (O14, waits for the Clients tab's OK). "Program ending soon" (S6) built 2 Dec 2026 on branch feature/dashboard-program-ending (no migration; uses the exported `lastDate()`). Message button not built (chat out of MVP, CW-D-19). |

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

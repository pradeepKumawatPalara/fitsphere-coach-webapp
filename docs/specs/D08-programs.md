# Spec · Programs tab (D08.3, D08.4, D09.1)

| | |
|---|---|
| **Status** | 🟡 Draft, 1 Dec 2026. Slice P1 approved by the owner on 1 Dec 2026. Slices P2 to P4 are outlined here; their acceptance criteria are written and approved before each slice starts (REQ-009). |
| **Tasks** | D08.3 Programs page, D08.4 Program builder, D09.1 Assign program (`docs/FEATURE_BOARD.md`, tracker "Daily plan"). |
| **Boards** | "04 · Programs · program cards" (`ProgramsList`), "04a · Program builder" (`ProgramDetail`), "04b · Programs · add, assign, settings, clients on program" (`ProgramsStates`), light and dark. |
| **Decision** | [CW-ADR-036](../adr/CW-ADR-036-programs.md) (🟡 Proposed). Builds on CW-D-25 (gym scoping), CW-D-20 (roles, Proposed), CW-D-09 (calendar and drag, Accepted), CW-D-19 (MVP scope, Accepted). |
| **Rules** | CLAUDE.md; REQ-009 to REQ-014 of `docs/STANDARD_IT_TESTING_RULES.md`; requirements doc section 8 (F-08, F-09). |
| **Risk tier** | High app, Medium feature (P1 to P3 hold no personal data; P4 writes to client calendars). |

## 1. Owner's answers (1 Dec 2026)

| Question | Answer |
|---|---|
| Program types | Build **both Standard and Live**, as the boards show. |
| FitSphere templates | **None for now.** The owner will supply program data later. The templates switch and "Use a copy" are built and work once data exists. |
| Who edits a program | The **head coach edits any program** in the gym. A **coach edits only their own.** |
| Program edits after assigning (TPL-002) | **Option A:** an edit to a program reaches every assigned client's calendar, on days still to come that the client has not done and the coach has not edited on that client's calendar. |
| Overlap with the Clients tab | Another developer builds the calendar (D05.3, D05.4, D06.x). Programs builds **only the parts it is blocked on** (slice P2), made reusable for the calendar. |

| Who sees a program (1 Dec 2026) | The **head coach sees every program** in the gym. A **coach sees, opens, copies and assigns** only programs **they created** or that **a head coach created**, and edits only their own. Other coaches' programs are hidden from them (`404`, as if they didn't exist). On a head coach's program, a coach sees **View** in place of **Edit**. |
| P1 approval | **Approved** by the owner on 1 Dec 2026. |

"Created by a head coach" means the program's owner is a head coach of the gym **now** (role at the time of the request). A program whose owner has left the gym or whose owner is unknown is seen only by the head coach, and its card shows no owner. A gym has one head coach at a time, so when the role is handed over, the new head coach's programs become visible to every coach and the former head coach's programs are no longer visible to other coaches (found while building; see open point 6).

## 2. Standard and Live

- **Standard:** days, not dates. Built as Week 1 to N, Day 1 to 7. Each client starts at Day 1 (or a chosen day) on their own start date, and it ends after the last day. Card shows "8 WK · 4 days a week".
- **Live:** calendar dates. Everyone on it does the same workout on the same date; a client who joins today starts with today's workout. Card shows "DAILY · Calendar dates".
- The type is chosen when the program is created and **cannot change afterwards** (the two keep their days differently).

## 3. Slices

| Slice | Task | Builds | Blocked on |
|---|---|---|---|
| **P1** | D08.3 | Programs page, programs API, Add program, Edit details, Program settings, Duplicate, Archive, templates switch and Use a copy, program page header | nothing |
| **P2** | (parts of D05.3, D05.4, D06.2) | Exercise search API and picker; workout API (workouts, exercises, sets, supersets, letters); workout editor component. Shared with the calendar. | agreement with the Clients-tab developer |
| **P3** | D08.4 | Program builder: Standard (week tabs, add and copy week, Day 1 to 7, hover toolbar, add menu) and Live (dates) | P1, P2 |
| **P4** | D09.1 | Assign dialog, Clients on this program, Remove, sync of program edits (Option A) | P3; writes the calendar tables the Clients-tab developer reads |

## 4. Slice P1 · Programs page (D08.3)

### 4.1 What exists

| Piece | Where | Use |
|---|---|---|
| `coach.programs`, `program_weeks`, `program_days`, `workout_templates`, `trainings` | `api/migrations/0004_workouts_programs_calendar.sql` | as is: name 1 to 80, description up to 1000, type, level, `is_template`, three client switches, `show_past_days`, `show_upcoming_days`, `version`, `archived_at` |
| Row level security: templates (gym id null) readable by every gym, writable by none; a gym's own rows only by that gym | `0006_rls_grants_triggers.sql` | as is |
| Route access and roles | `api/src/app.ts` (`access`, `roles`) | as is |
| Programs route | `src/routes/_app/programs.tsx` | placeholder, replaced |

**No migration is needed for P1.**

### 4.2 API

All routes need a signed-in member. The gym id comes from the membership, never the request. A program from another gym, a program the caller may not see (section 1), or an id that doesn't exist, all answer `404 NOT_FOUND` the same way.

**Can see:** head coach: every program of the gym; coach: their own and those owned by a current head coach of the gym. Templates: everyone. **Can edit:** head coach: every gym program; coach: their own. Templates: no one.

| Route | Who | Does |
|---|---|---|
| `GET /v1/coach/programs` | member | Query: `q` (name or description, contains, ignoring case), `type` (`standard` \| `live`), `level` (`beginner` \| `intermediate` \| `advanced`), `templates` (`true` adds FitSphere templates), `limit` (default 24, up to 48) and `offset`, like the other lists. Newest first; templates after the gym's own. Returns per program: id, name, description, type, level, is template, owner (id, name, initials), weeks, days a week (min and max), active clients count, up to 3 active clients' initials, can edit. Also `counts { all, standard, live, own, templates }` for the header and chips, which follow `q` and `level` but not `type`. Archived programs are left out. |
| `POST /v1/coach/programs` | member | Body: name, description, type, level. Creates the program in the gym, owned by the caller, with Week 1 for a Standard program. `201` with the program. |
| `GET /v1/coach/programs/:id` | member | One program (own gym or template): the list fields plus the settings, weeks (number and name) and `canEdit`. |
| `PATCH /v1/coach/programs/:id` | owner, head coach | Name, description, level, and the settings (comments, messages, videos, past and upcoming visibility). Type cannot change: `400 TYPE_LOCKED`. Templates: `403 TEMPLATE_READ_ONLY`. A coach on another coach's program: `403 FORBIDDEN`. |
| `POST /v1/coach/programs/:id/copy` | member | "Use a copy" on a template, "Duplicate" on a gym program. Copies the program with its weeks, days and workouts (exercises and sets) into the gym, owned by the caller, named "Copy of …" (cut to 80 characters). The source is unchanged. Clients are not copied. 30 a minute per person. |
| `POST /v1/coach/programs/:id/archive` | owner, head coach | Hides the program from the list. Its clients keep their calendars (P4 decides what archiving does to an active assignment). Audit row. |
| `POST /v1/coach/programs/:id/restore` | owner, head coach | Brings it back (used by the Undo of the archive toast). Audit row. |

Days a week: per week, the number of days (1 to 7) holding at least one workout; the card shows the smallest and largest across weeks ("4 days a week", or "3–4 days a week"). A program with no workouts shows "No workouts yet". Weeks: the number of `program_weeks`.

Error messages never contain names. Every write is validated with Zod; unknown fields are refused.

### 4.3 Web

**Programs page** (board `ProgramsList`):
- Header: "Programs", the line "Build once, give to many clients. {own} by {gym}" plus ", {templates} ready-made by FitSphere" when templates are shown and exist; **Add program** button.
- Toolbar: search box (focus with `/`, debounced, in the URL); chips **All / Standard / Live** with counts; **level** select (Any level, Beginner, Intermediate, Advanced); **Show FitSphere templates** switch (off by default, in the URL). A program of level "All levels" shows under every level filter.
- Cards in a grid that fills each row with cards at least 16 rem wide, as on the board (2 across at 768 px, 4 at 1440 px): type badge (STANDARD / LIVE), ⋯ menu, length ("8 WK" or "DAILY"), days a week or "Calendar dates", name, description (2 lines), level, active clients (initials and "N active", or "No one yet"), owner initials with name in the tooltip, and **Edit** (can edit), **View** (cannot edit), or **Use a copy** (template).
- Card ⋯ menu: **Open**; **Settings**, **Duplicate**, **Archive** (only with can-edit; Duplicate for every member); template: **Use a copy**.
- Legend line at the bottom, as on the board.
- Load more on scroll, 24 at a time.
- States: skeleton cards while loading; error with Retry; empty gym: "No programs yet" with **Add program**; no match: "No programs match" with **Clear filters**.

**Add program dialog** (board 04b A): Name, Description, Type (Standard / Live cards with their explanation), Level chips (Beginner, Intermediate, Advanced, All), **Cancel**, **Create and add workouts**. On success it opens the new program's page.

**Program page** (`/programs/$programId`, header of board `ProgramDetail`): ‹ Programs; type badge, level, length, days a week, active clients; name; description with Show more; **Settings**; **Edit details** (same fields as Add, without type); **Clients · N** and **Assign program** shown disabled with "Coming next" until P4; "Send my changes to assigned clients" not shown until P4. The body says the builder comes next (until P3). A program the caller cannot edit opens read-only.

**Program settings dialog** (board 04b C): Clients can comment, Clients can message the coach, Clients can upload videos (switches); Show past workouts (All, last 30, 14, 7 days, None); Show upcoming (All, This week only, next 14, 30 days); **Cancel**, **Save**. Settings take effect for clients in P4.

**Archive:** confirm dialog, then a toast with **Undo** (restore).

**Sidebar:** the Programs count shows the gym's own active programs.

Light and dark themes, `rem` sizes, the same layout at 768, 1024, 1280 and 1440 px, keyboard use with visible focus, labels on every field, `aria-label` on icon buttons.

### 4.4 Acceptance criteria (P1)

| ID | Criterion |
|---|---|
| AC-PRG-01 | A coach creates a Standard program with name, description and level; it appears first in the list, owned by them, with Week 1 and "No workouts yet". |
| AC-PRG-02 | A coach creates a Live program; its card shows LIVE, "DAILY" and "Calendar dates". |
| AC-PRG-03 | Name is required and at most 80 characters; description at most 1000. The dialog shows the error by the field and the API refuses with `400 VALIDATION`. |
| AC-PRG-04 | The list shows only the caller's gym's programs (and templates when switched on). A program id of another gym answers `404` on every route, the same as an unknown id. |
| AC-PRG-05 | Search matches name or description ignoring case; type chips and level filter narrow the list; chip counts follow search and level; filters live in the URL and survive a refresh. |
| AC-PRG-06 | A program of level "All levels" appears under every level filter. |
| AC-PRG-07 | The head coach can edit, change settings of and archive any program in the gym. |
| AC-PRG-08 | A coach can edit, change settings of and archive only programs they own. On a head coach's program the API answers `403` to those writes, and the card shows View, not Edit, with no Settings or Archive in the menu. |
| AC-PRG-09 | A coach can open (read-only) and duplicate a head coach's program. The copy is owned by the coach who copied it. |
| AC-PRG-21 | A coach does not see another (non-head) coach's programs: they are missing from the list and counts, and every route answers `404` for them. The head coach sees all of them. |
| AC-PRG-22 | When a coach is made head coach, their programs become visible to every coach; a program whose owner has left the gym is seen only by the head coach. |
| AC-PRG-10 | The type of a program cannot change after creation (`400 TYPE_LOCKED`; no type field in Edit details). |
| AC-PRG-11 | Settings save and reload with the values chosen. |
| AC-PRG-12 | Use a copy on a template makes a program in the caller's gym with the same weeks, days and workouts; the template is unchanged; a template cannot be edited, archived or have its settings changed (`403 TEMPLATE_READ_ONLY`). |
| AC-PRG-13 | Duplicate copies weeks, days and workouts but no clients, named "Copy of {name}". |
| AC-PRG-14 | Archive hides the program from the list; Undo in the toast brings it back; both write an audit row with who, when and which program (no names). |
| AC-PRG-15 | With no templates in the database, the switch on shows the same list and no template line in the header. |
| AC-PRG-16 | Days a week shows the smallest and largest number of workout days across weeks; weeks shows the number of weeks; active clients count only active trainings. |
| AC-PRG-17 | Every screen has loading, empty, no-match and error states; Retry refetches. |
| AC-PRG-18 | Keyboard only: `/` focuses search; every card action, menu and dialog works without a mouse; axe finds no violations on the page and the dialogs. |
| AC-PRG-19 | Copy is limited to 30 a minute per person (`429 RATE_LIMITED`). |
| AC-PRG-20 | The layout is the same at 768, 1024, 1280 and 1440 px, in light and dark. |

### 4.5 Tests planned (P1)

- API (Vitest, real database, `api/test/programs.test.ts`): AC-PRG-01 to 16 and 19, including another gym (404), coach vs head coach (403), template read-only, copy depth (weeks, days, workouts, exercises, sets) and audit rows.
- Web (Vitest, Testing Library, MSW, next to the code): page, filters and URL, cards for each role, dialogs, states, axe (AC-PRG-03, 05, 08, 15, 17, 18).
- Playwright (`e2e/programs.spec.ts`, stand-in API): create, filter, archive and undo (AC-PRG-01, 05, 14, 20).
- Manual test sheet `docs/MANUAL_TESTS_D08.md` for the owner.

## 5. Slice P2 · Shared workout pieces (outline)

Built only because P3 needs them; made for the calendar to reuse. Agreed with the Clients-tab developer before starting.

- **Exercise search API:** `GET /v1/coach/exercises?q=&pattern=&equipment=` over FitSphere's library (`coach_read.exercise_library`) and the gym's custom exercises; close match ("squa" finds squats). Not included: the Library page and adding custom exercises (D05.3, theirs).
- **Workout API:** the content of a workout (title, coach note, warm-up, cool-down, exercises in order with letters A, B1, B2, superset groups, main or conditioning block, sets with reps, weight, tempo, RPE, rest, duration, distance, per side, note). Stored in `workout_templates`, `workout_exercises`, `exercise_sets`. Not included: calendar entries (D05.4, theirs).
- **Workout editor component** (`src/features/workouts/`): the editor of D06.2 (title, coach note, warm-up, exercises via picker, prescription, conditioning, cool-down, supersets with a non-drag "Link as superset", reorder with buttons and drag), taking a workout and returning changes, so the calendar can mount it.
- Open: the exact list of set fields (requirements open question 5); the table allows the fields above.

## 6. Slice P3 · Program builder (outline)

- **Standard:** week tabs (name each week, e.g. "Build"), **+ Week**, **Copy week N to…**, Day 1 to 7 columns, a workout card per day (letters, supersets, prescription), rest day with a note, hover toolbar (Edit, Move to another day, Copy, Delete with Undo, Select), empty-day menu (Workout, Rest day, Paste), keyboard alternatives for every drag (WCAG 2.5.7).
- **Live:** the same columns by calendar date, scrolling by week, with ‹ › and Today.
- Editing a program never changes a client calendar directly; P4 sends the changes.

## 7. Slice P4 · Assign and sync (outline)

- **Assign dialog** (board 04b B): start date, start from (Day N, week N; Standard only, Live starts today or a chosen date), coach filter (head coach), client search by name or tag, selected list, warning when a client already has workouts after the start date (they are replaced), **Assign to N clients**. Rate limited and audited; creates one training per client and their calendar workouts.
- **Clients on this program** (board 04b D): client, start, week N of M, progress, **Remove** (keeps past workouts, deletes those still to come).
- **Sync (Option A):** "Send my changes to assigned clients" (on by default). When the program changes, future days of each assigned client update, except days done by the client and days the coach changed on that client's calendar. Needs a migration: each calendar workout records the program day it came from and whether it was edited on the client's calendar.
- Program settings (comments, messages, videos, visibility) apply to the client app from here.

## 8. Open points

1. ~~Who sees which program~~: answered 1 Dec 2026 (section 1).
2. P2: which set fields (sets, reps, weight, tempo, rest, RPE, duration, distance) the editor shows.
3. P4: what archiving a program with active clients does (keep their trainings, or ask to remove them).
4. The ⋯ card menu and the Archive and Undo flow are not on a board.
5. Template data: format and number of programs the owner will supply.
6. Handing over the head coach role hides the former head coach's programs from other coaches (section 1). Confirm that is wanted, or say whether programs should stay visible (for example by marking them "shared with the team").

## 9. Built (P1), 1 Dec 2026

- API: `api/src/routes/programs.ts` (list, create, get, update, copy, archive, restore), three error codes in `api/src/errors.ts`, the Programs count in `api/src/routes/summary.ts` now follows the visibility rule. Tests: `api/test/programs.test.ts` (18 tests: AC-PRG-01 to 16, 19, 21, 22).
- Web: `src/features/programs/` (page, card, dialogs, program page, queries, labels), routes `src/routes/_app/programs.index.tsx` and `programs.$programId.tsx` (the old placeholder `programs.tsx` is removed), types in `src/lib/api.ts`. Tests: `src/features/programs/programs.test.tsx` (16 tests with axe).
- Playwright: `e2e/programs.spec.ts` (8 tests: create, filter and URL, archive and Undo, axe, 4 widths), programs added to the stand-in API `e2e/support/fake-api.ts`.
- One change from the board: the owner's initials badge uses the avatar orange instead of the board's orange on peach, which failed contrast (4.44:1, needs 4.5:1).
- Manual test sheet: `docs/MANUAL_TESTS_D08.md`.

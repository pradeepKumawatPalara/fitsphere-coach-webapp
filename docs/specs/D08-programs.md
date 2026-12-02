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
| FitSphere templates | ~~None for now~~. **Dropped on 2 Dec 2026**: no templates and no copying (see "Owner's change" below). |
| Who edits a program | The **head coach edits any program** in the gym. A **coach edits only their own.** |
| Program edits after assigning (TPL-002) | **Option A:** an edit to a program reaches every assigned client's calendar, on days still to come that the client has not done and the coach has not edited on that client's calendar. |
| Overlap with the Clients tab | Another developer builds the calendar (D05.3, D05.4, D06.x). Programs builds **only the parts it is blocked on** (slice P2), made reusable for the calendar. |

| Who sees a program (1 Dec 2026) | The **head coach sees every program** in the gym. A **coach sees, opens, copies and assigns** only programs **they created** or that **a head coach created**, and edits only their own. Other coaches' programs are hidden from them (`404`, as if they didn't exist). On a head coach's program, a coach sees **View** in place of **Edit**. |
| P1 approval | **Approved** by the owner on 1 Dec 2026. |

"Created by a head coach" means the program's owner is a head coach of the gym **now** (role at the time of the request). A program whose owner has left the gym or whose owner is unknown is seen only by the head coach, and its card shows no owner. A gym has one head coach at a time, so when the role is handed over, the new head coach's programs become visible to every coach and the former head coach's programs are no longer visible to other coaches (found while building; see open point 6).

### Owner's change, 2 Dec 2026: no templates, no copying

The owner asked for **Assign program on every program**, editing by **the head coach or the program's creator at any time**, and **no copy concept**. So:
- There are **no FitSphere templates**: the "Show FitSphere templates" switch, the template badge and **Use a copy** are gone. Programs with no gym from before are never shown (AC-PRG-23).
- There is **no Duplicate** and no copy route (`POST /v1/coach/programs/:id/copy` is removed).
- **Assign program** and **Clients** are on every program page, also for a coach viewing a head coach's program (they assign it to their own clients).
- The **6-Week Full-Body Hypertrophy** program is now a normal program of **Test Gym** and **Atom Pace** (each gym its own copy), owned by each gym's head coach (seed `api/seed/programs/6-week-full-body-hypertrophy.sql`, `npm run seed:programs`; applied to the shared database on 2 Dec 2026).
- Criteria no longer apply: AC-PRG-09 (copying part), AC-PRG-12, 13, 15, 19. Added: **AC-PRG-23** "A program with no gym is never listed or reachable, and programs cannot be copied." Tracker D08.3's "3 FitSphere templates with Use a copy" is replaced by this.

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
| AC-PRG-23 | A program with no gym (the earlier template idea) is never listed or reachable on any route, and programs cannot be copied (owner, 2 Dec 2026). |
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

## 5. Slice P2 · Shared workout pieces

| | |
|---|---|
| **Status** | 🟡 Approved by the owner on 1 Dec 2026, with four additions the same day (section 5.0). Decision [CW-ADR-037](../adr/CW-ADR-037-workouts-publish-and-sync.md) (🟡 Proposed). The Clients-tab developer had pushed no workout or calendar code at that time. |
| **Boards** | "02b · F · Picking an exercise" (picker), "02d · Empty day … Workout" (editor), "04a · Program builder" and "02d · Paste" (how a workout reads: "A1 Bench press 4 × 8 @ 60 kg", superset link). |
| **Why here** | The builder (P3) needs them. They are parts of D05.3 (exercise search and picker), D05.4 (workout content) and D06.2 (workout editor), built once and **made for the client calendar to reuse**. The Library page, custom exercise creation and calendar entries stay with the Clients-tab developer. |

### 5.0 Owner's additions and answers (1 Dec 2026)

The client's phone app will use these workouts, so:

| Need | What P2 does |
|---|---|
| Coaches create, edit, move, copy and delete a client's workouts and rest days | **The calendar workout API** (5.8) and the editor are built here, ready for the calendar. **The calendar screens stay with the Clients-tab developer** (owner's answer). |
| Only real exercises | Exercises come only from the picker (FitSphere's list or the gym's own). The API refuses anything else and takes the name from the library. |
| A Publish button | Calendar items start as **drafts** the client cannot see. Editing a published item **holds the changes until Publish** again (owner's answer); **Discard changes** goes back to the published version. |
| A quick "has anything changed?" | A **plan version per client**, raised by the database on every published change, and read-only views for the client app's API. The phone's endpoint is built in the client repo (owner's answer). |
| Set fields | 5.4 confirmed by the owner for weight × reps: sets, reps, weight, RPE, tempo, rest. |
| Movement patterns | **Free text the coach writes while building**, kept per gym and exercise, filled in next time, and used by the picker's Patterns group. |
| Coach note video | Goes with the calendar work, not P2. |

### 5.1 What the database already has (read 1 Dec 2026, no personal data)

- **2,119 FitSphere exercises** in `app.exercises` (name, group such as barbell or bodyweight, `log_type`, aliases) with details (primary muscle, equipment, video link, mostly empty) in `app.exercise_details`, readable through `coach_read.exercise_library`.
- `coach.exercises` (a gym's custom exercises): **0 rows**; creating them is D05.3.
- `coach.exercise_patterns` (movement patterns): **0 rows**, so the board's "Patterns" group has no data yet.
- `coach.exercise_synonyms`: **0 rows**. No `pg_trgm` extension in the database.
- Workout tables from migration 0004: `workout_templates` (name, label, coach note, warm-up, cool-down), `workout_exercises` (position, label, block main or conditioning, exercise code or custom id, name, superset group, note, demo video), `exercise_sets` (reps, weight in grams, tempo, RPE, rest, duration, distance, per side, note). A workout exercise belongs to a template **or** to one calendar activity, so the same content model serves programs and the calendar.

**Migration 0018** (CW-ADR-037): `calendar_activities` gains `published_at`, `draft` (the working copy, JSON), `warmup_text`, `cooldown_text`, `deleted_at`; new tables `coach.client_plan_versions` and `coach.gym_exercise_patterns`; a trigger that raises the plan version; schema `coach_client` with read-only views of published items. Existing calendar items are marked published so nothing a client can see disappears. **Not applied to the shared database by me**: migrations 0015 to 0017 are already waiting there (see the setup notes); apply them together when the team agrees.

### 5.2 Exercise search (API)

`GET /v1/coach/exercises?q=&equipment=&limit=` (member; 60 a minute per person).

- Searches FitSphere's library and the caller's gym's custom exercises. Returns up to 20 (`limit` up to 50): code or custom id, name, group, equipment, primary muscle, log type, video link, and the source (`fitsphere` or `gym`). Also `equipment` counts over all matches, for the board's Equipment group.
- **Close match** (the API decides, never the browser): every word typed must match a word of the name, aliases or equipment, either as the start of it ("squa" → "Squat") or with one typo for words of 4 to 6 letters and two for longer ones ("dumble" → "Dumbbell"). Also built-in short forms: db → dumbbell, bb → barbell, kb → kettlebell, rdl → Romanian deadlift, ohp → overhead press. Order: exact name, then name starting with the text, then by how close.
- The library (about 2,000 names) is read once and kept in the API's memory for 10 minutes, then matched in the API; no database extension or migration. Custom exercises are read per request (gym-scoped by row level security).
- The search text is never logged.
- **Movement patterns:** the gym's own patterns (5.0) that match the text are returned as a Patterns group with counts; choosing one narrows the results to exercises the gym gave that pattern. Each result carries the gym's pattern for it, if any.

### 5.3 Workout content (API module, no routes yet)

A module `api/src/workouts/` that reads and writes one workout's whole content, for a workout template now (P3 calls it from the program-day routes) and for a calendar activity later (the calendar calls it):

- **Content:** name (1 to 80), coach note, warm-up and cool-down (each up to 1000), exercises in order (up to 30), each with: exercise (FitSphere code or custom id only; the name is taken from the library, never from the browser), movement pattern (free text, up to 40, saved for that exercise in the gym), block (main or conditioning), superset with the next one or not, note (up to 500), and sets (1 to 20), each set with the fields of 5.4.
- **Saving replaces the whole content in one transaction** (Save / Cancel in the editor: nothing is saved until Save).
- **Letters are worked out by the API**, never sent by the browser: main and conditioning are lettered separately from A; a run of exercises linked as a superset shares a letter and is numbered (A1, A2); a lone exercise has the letter alone (B). The stored letter always matches the order.
- A FitSphere code that doesn't exist, or a custom exercise of another gym, is refused (`400 VALIDATION_FAILED`). Weight is stored in grams; the browser sends kg or lb as the coach's unit setting says, and the API converts.

### 5.4 Set fields by exercise type (proposed answer to open question 5)

| Log type of the exercise | Fields the editor shows |
|---|---|
| weight × reps (barbell, dumbbell, machine, cable, kettlebell) | sets, reps, weight, RPE, tempo, rest |
| reps (bodyweight, band) | sets, reps, RPE, tempo, rest |
| time, time only (holds, yoga, sport) | sets, duration, rest |
| weight × time | sets, weight, duration, rest |
| distance × time, cardio machine, treadmill | sets, distance, duration, rest |
| custom exercise (no log type) | as weight × reps |

Every exercise also has **per side** ("each leg") and a note. By default every set has the same values ("4 × 8 @ 60 kg"); **Vary by set** shows one row per set.

### 5.5 Web

- **Exercise picker** (`src/features/workouts/exercise-picker.tsx`, board 02b F): the exercise row's name box is a combobox. Typing shows Equipment (with counts; choosing one narrows the list) and Exercises (name, muscle · equipment, a FitSphere or {gym} badge); arrow keys, Enter and Escape work; a demo-video link shows when the exercise has one. Loading, no-match ("No exercises match …") and error states.
- **Workout editor** (`src/features/workouts/workout-editor.tsx`, board 02d): name; **Coach's note**, **Add warm-up**, **Add cool-down** open on click; exercise rows with the letter, the picker, the prescription (5.4), per side, note; **+ Exercise** and **+ Conditioning**; per row: Move up, Move down, Link with next as superset / Unlink, Remove, and drag to reorder (dnd-kit, CW-D-09: adds `@dnd-kit/core` and `@dnd-kit/sortable`); letters update as you go; **Save** and **Cancel** (Cancel discards everything since opening). It takes a workout and a save function, so the program builder and the calendar both mount it.
- **Prescription text** (`src/features/workouts/prescription.ts`): one function that writes a set list as the boards do: "4 × 8 @ 60 kg · RPE 7 · rest 2:00", "3 × 12 each leg", "3 × 45 s", "20 min". Used by the editor now and by the builder cards in P3.
- Weight shows in the coach's unit (kg or lb, from Settings).

### 5.8 Calendar workouts API (for the calendar screens)

All under `/v1/coach/clients/:clientId/calendar`. The head coach reaches any client of the gym, a coach their own clients; anyone else gets `404` (same rule as the other client routes). An archived client's calendar is read-only (`409 CLIENT_ARCHIVED`).

| Route | Does |
|---|---|
| `GET ?from=&to=` | Items between two dates (at most 62 days), each with day, type (workout or rest), position, title, status (planned, done, missed), **publish state** (`draft`, `published`, `changed` = published with unpublished changes) and the coach's view of its exercises (letter, name, prescription). Deleted items are left out. |
| `POST` | Adds a workout or rest day on a day, as a **draft**. Optional content. |
| `GET /:id` | One item with its whole content: the working copy if there is one, else the published content. |
| `PUT /:id` | Saves the content (5.3). A draft or a published item: the save goes to the working copy; the client sees nothing new. |
| `POST /:id/publish`, `POST /publish {from, to}` | Publishes one item, or every draft and changed item in a date range ("Publish week"). Publishing writes the working copy into the published tables, clears it, and raises the plan version. |
| `POST /:id/discard` | Drops unpublished changes (the published version stays). For a never-published draft: not allowed (delete it instead). |
| `POST /:id/move {day, position}` | Moves an item to another day or place in the day. Applies at once, also for a published item. |
| `POST /copy {ids, toDay}` or `{ids, offsetDays}` | Copies items (one, a day, or a week) as drafts. Up to 50 at a time. |
| `DELETE /:id`, `POST /:id/restore` | Deletes (kept as a tombstone so phones learn it is gone) and Undo. |

A workout the client has marked **done** can be edited and published again, but not moved or deleted (`409 WORKOUT_DONE`; CW-ADR-037 point 8).

**Plan version:** a trigger raises `coach.client_plan_versions.version` for the client on every change to a published item (publish, move, delete, restore, and status changes the client app makes). **Client app read path:** schema `coach_client` holds read-only views of published items, their exercises and sets, tombstones, and the plan versions; drafts and working copies are never in them. The client repo grants them to its API's role and builds the phone's "has anything changed?" call (CW-ADR-037, open point 1).

### 5.6 Acceptance criteria (P2)

| ID | Criterion |
|---|---|
| AC-WRK-01 | Typing "squa" lists squat exercises from FitSphere's library, best matches first. |
| AC-WRK-02 | Close match: "dumble" finds dumbbell exercises; "db press" finds dumbbell presses; every typed word must match. |
| AC-WRK-03 | The gym's custom exercises appear with the gym's badge; another gym's custom exercises never appear. |
| AC-WRK-04 | Choosing an Equipment entry narrows the results to that equipment; the counts match the results. |
| AC-WRK-05 | The search needs a signed-in member, returns at most 50, and never logs the search text. |
| AC-WRK-06 | Saving a workout stores name, notes, warm-up, cool-down, exercises in order and their sets; reading it back gives the same content. |
| AC-WRK-07 | Letters follow the order: a superset of two is A1, A2; the next lone exercise is B; conditioning starts again at A. After a reorder, letters are recalculated. |
| AC-WRK-08 | A workout with an unknown FitSphere code, another gym's custom exercise, more than 30 exercises, more than 20 sets, or a name over 80 characters is refused and nothing changes. |
| AC-WRK-09 | Weight sent in lb is stored in grams and shown back in lb with the same value (to 0.5). |
| AC-WRK-10 | The editor shows the set fields of 5.4 for each exercise type. |
| AC-WRK-11 | Move up, Move down and drag reorder exercises; the letters update at once. |
| AC-WRK-12 | Link with next makes a superset (shared letter, numbered); Unlink splits it. Both work without a mouse. |
| AC-WRK-13 | Cancel discards every change since the editor opened; Save sends the whole content once. |
| AC-WRK-14 | The prescription text matches the boards' examples: "4 × 8 @ 60 kg · RPE 7 · rest 2:00", "3 × 12 each side" (the board's "each leg"), "3 × 45 s", varying sets as "3 × 10–8". |
| AC-WRK-15 | The picker and editor work by keyboard alone (combobox arrows, Enter, Escape; every row action reachable) and axe finds no violations. |
| AC-WRK-16 | Only real exercises: the editor has no free-text exercise; the API refuses an exercise without a valid code or gym custom id, and stores the library's name whatever name is sent. |
| AC-WRK-17 | A movement pattern typed for an exercise is saved for the gym, filled in next time that exercise is picked, and offered in the picker's Patterns group; another gym never sees it. |
| AC-WRK-18 | A new calendar workout or rest day is a draft: it is not in the `coach_client` views and does not raise the plan version. |
| AC-WRK-19 | Publish makes it visible in the views with its exercises and sets, and raises the plan version by one. |
| AC-WRK-20 | Editing a published workout changes nothing in the views until Publish; the coach sees state `changed`; Discard changes returns to the published content. |
| AC-WRK-21 | Moving or deleting a published item shows in the views at once (a deleted one as a tombstone) and raises the version; Restore undoes a delete. |
| AC-WRK-22 | Copy makes drafts on the target days with the same content; the originals are unchanged. |
| AC-WRK-23 | The plan version does not change for edits to drafts, working copies or another client's items; a client's version is not visible to another gym. |
| AC-WRK-24 | A coach cannot reach another coach's client's calendar (`404`); the head coach can; an archived client's calendar refuses writes; a done workout cannot be edited, moved or deleted. |
| AC-WRK-25 | Existing calendar items stay visible after migration 0018 (marked published). |

### 5.7 Tests planned (P2)

- API (Vitest, real database, `api/test/exercises.test.ts`, `api/test/workouts.test.ts`, `api/test/calendar.test.ts`): AC-WRK-01 to 09, 16 to 25.
- Web (Vitest, Testing Library, MSW, axe): picker, editor, prescription text (AC-WRK-10 to 15).
- Nothing to see in the running app until P3 mounts the editor in the builder; a development-only preview of the editor in the UI gallery (`/dev/ui`) lets you try it in P2.

## 6. Slice P3 · Program builder (D08.4)

| | |
|---|---|
| **Status** | 🟡 Approved by the owner on 1 Dec 2026, with one change: copying a week onto a week that has items **adds** the copies beside them (the coach deletes extras by hand). |
| **Board** | "04a · Program builder · week tabs, vertical Day 1–7 columns, hover toolbar Day 4, add menu Day 7" (light and dark). |
| **Uses** | The P2 workout editor and workout content module; tables `program_weeks`, `program_days`, `workout_templates` (migration 0004). **No migration.** |
| **Rule** | Editing a program never changes a client calendar. Sending changes to assigned clients ("Send my changes…", Option A) is P4. Every builder change raises `programs.version` so P4 knows what changed. |

### 6.1 What the coach can do

**Standard program** (days, not dates):
- **Week tabs** "Week 1 · Build", "Week 2 · Push"… Rename a week (up to 40 characters, optional). **+ Week** adds one at the end (up to 104). **Delete week** removes it and its days; later weeks move up one. A program keeps at least one week.
- **Copy week N to…**: to a new week at the end, or onto an existing week, where the copies are **added beside** what is there (owner, 1 Dec 2026); the coach deletes extras by hand.
- **Day 1 to 7 columns** for the chosen week, with the board's note "Days 1–7, not dates. Each client's Day 1 is the start date picked when assigning."

**Live program** (calendar dates): the same seven columns showing one calendar week (Mon to Sun) with ‹ › and **This week**; no week tabs. A Live program can hold dates up to 2 years ahead.

**In every day column:**
- **Workout cards** as on the board: name, then one line per exercise "A Bench press 4 × 8 · RPE 7 · rest 2:00" with a link mark between superset exercises (prescription text from P2). A day can hold more than one item; a **rest day** shows "Rest day" and its note.
- **Empty day: add menu** with **Workout** (opens the editor in the column), **Rest day** (with an optional note, up to 200), **Paste** (greyed out until something is copied).
- **Toolbar on hover and on keyboard focus**: **Edit**, **Move to another day** (a dialog: week and day, or date; the non-drag alternative, WCAG 2.5.7), **Copy** (then Paste on any day, any week), **Delete** (with **Undo** in a toast), **Select**.
- **Select** several items, then **Copy** or **Delete** them together.
- **Drag** an item to another day or to another place in the same day (dnd-kit).
- **Edit** opens the P2 editor inside the column; Save stores it, Cancel discards.

**Who:** the program's owner and the head coach edit (CW-ADR-036). Anyone else who can see the program (a coach on a head coach's program) and every FitSphere template see the same builder **read-only**: no add menu, no toolbar, no drag.

### 6.2 API

All under `/v1/coach/programs/:id`. Seeing follows the program's visibility (otherwise `404`); every write needs edit rights (`403`, templates `403 TEMPLATE_READ_ONLY`), and an archived program is read-only (`409 PROGRAM_ARCHIVED`).

| Route | Does |
|---|---|
| `GET /days?week=N` (Standard) or `GET /days?from=&to=` (Live, at most 62 days) | The items of a week or date range, in day and position order, each with its workout's whole content or its rest note. |
| `POST /days` | Adds a workout (P2 content) or a rest day on a day (`weekNo` + `dayNo`, or `date`). |
| `PUT /days/:dayId` | Saves a workout's content, or a rest day's note. |
| `POST /days/:dayId/move` | To another day (and position); within the program only. |
| `POST /days/copy {ids, to}` | Copies items to a day (Paste): each copy gets its own workout, so editing one never changes the other. Up to 50. |
| `DELETE /days/:dayId` | Deletes an item and its workout. Undo re-adds it from what the page kept. |
| `POST /weeks`, `PATCH /weeks/:n`, `DELETE /weeks/:n` | Add a week at the end, rename, delete (later weeks renumbered). Standard only. |
| `POST /weeks/:n/copy {toWeek}` | Copies a week to a new week at the end (`toWeek` omitted) or onto an existing week, adding the copies after its items. |

Every write raises `programs.version` by one. Copying a program (P1 "Duplicate" and "Use a copy") already copies all of this.

### 6.3 Acceptance criteria (P3)

| ID | Criterion |
|---|---|
| AC-BLD-01 | A Standard program shows its week tabs with names and Day 1 to 7 columns for the chosen week; a Live program shows Mon to Sun of one calendar week with ‹ ›, This week and dates. |
| AC-BLD-02 | Adding a workout on an empty day opens the editor in that column; Save shows the card with its name, letters and prescription lines; Cancel adds nothing. |
| AC-BLD-03 | Adding a rest day shows "Rest day" and its note; a day can hold more than one item, in order. |
| AC-BLD-04 | Edit opens the saved workout in the editor; Save updates the card; the change is stored. |
| AC-BLD-05 | Move to another day (dialog, keyboard only) and drag move the item; both are stored and survive a reload. |
| AC-BLD-06 | Copy then Paste puts a copy on the chosen day, in any week; editing the copy does not change the original. Paste is greyed out until something is copied. |
| AC-BLD-07 | Delete removes the item and shows Undo; Undo brings back the same workout on the same day. |
| AC-BLD-08 | Select several items, then Copy or Delete applies to all of them. |
| AC-BLD-09 | + Week adds a week at the end; renaming a week shows on its tab; deleting a week removes its items and renumbers later weeks; the last week cannot be deleted. |
| AC-BLD-10 | Copy week to a new week makes an exact copy; copying onto a week that has items adds the copies after them and removes nothing. |
| AC-BLD-11 | The cards on the Programs page show the new length and days a week after building (e.g. 8 WK, 4 days a week). |
| AC-BLD-12 | A coach viewing a head coach's program, and anyone viewing a FitSphere template, sees the builder read-only; the API refuses their writes (`403`). |
| AC-BLD-13 | Another gym's program, or a program the caller may not see, answers `404` on every builder route; an archived program refuses writes. |
| AC-BLD-14 | Every builder write raises the program's version by one; reading does not. |
| AC-BLD-15 | Building never changes any client calendar or the client plan version. |
| AC-BLD-16 | Every action works by keyboard alone (toolbar on focus, menus, Move dialog, Select), and axe finds no violations; light and dark, 768 to 1440 px. |

### 6.4 Tests planned (P3)

- API (Vitest, real database, `api/test/program-builder.test.ts`): AC-BLD-02 to 15 at the API level.
- Web (Vitest, Testing Library, MSW, axe): week tabs, day columns, add menu, toolbar, Move dialog, copy and paste, select, undo, read-only (AC-BLD-01 to 12, 16).
- Playwright (`e2e/program-builder.spec.ts`, stand-in API): build week 1, copy to week 2, move and undo, 4 widths (AC-BLD-01, 05, 07, 10, 16).
- Manual test sheet: section 6 added to `docs/MANUAL_TESTS_D08.md`.

### 6.5 Open points (P3)

1. ~~Copy onto a week with items~~: answered 1 Dec 2026, add beside.
2. ~~Live programs~~: answered 1 Dec 2026, plan up to 2 years ahead; past dates editable.

## 7. Slice P4 · Assign program and sync (D09.1)

| | |
|---|---|
| **Status** | 🟡 Approved by the owner on 1 Dec 2026 (all five choices of CW-ADR-038 as proposed). Built the same day. |
| **Boards** | "04b · B Assign program", "04b · D Clients on this program", the "Send my changes to assigned clients" switch on "04a", "02b · G Assign a program from the calendar" (the calendar developer can call the same API). |
| **Decision** | [CW-ADR-038](../adr/CW-ADR-038-assign-and-sync.md) (🟡 Proposed). Follows CW-D-36 (Option A) and CW-D-37 (Publish, plan version). |
| **Migration** | 0019: `calendar_activities.program_day_id` (the program day it came from) and `calendar_activities.coach_edited_at` (set when a coach changes it on the client's calendar, so sync leaves it alone); `programs.sync_to_clients` (the switch, on by default); view `coach_client.plan_trainings` (each client's active programs with their settings, for the client app). |

### 7.1 What the coach can do

**Assign** (program page › **Assign program**, board 04b B):
- **Standard:** start date and **Start from** (Day 1 of week 1 by default; any day of any week). Each client's Day 1 lands on the start date.
- **Live:** start date (today by default); the client gets every program date from then on, including dates added later.
- **Clients:** search by name or tag; the head coach can filter by coach and pick any client of the gym; a coach picks their own clients. Archived clients are not offered. Each row says "No program", "On {program}" or "Has workouts after {date}". A **Selected · N** list with Remove.
- **When a client already has planned workouts in that period:** **Replace them** (default, as on the board: "Nikhil has workouts after 30 Nov; they'll be replaced") or **Keep both**. Done workouts are never replaced.
- **Assign to N clients** (up to 50 at a time). Each client gets their workouts and rest days on their calendar, **published** (assigning is the coach's decision to show them), and their plan version goes up once.

**Clients on this program** (program page › **Clients · N**, board 04b D): each client with start date, "week N of M" (Standard) or "since {date}" (Live), progress (days passed out of the program's length) and **Remove**. Remove keeps past workouts and removes the ones still to come that the coach has not changed by hand.

**Send changes to clients (Option A):**
- The **Send my changes to assigned clients** switch (on by default) sits on the program page.
- Building never sends anything by itself (CW-D-37: clients see only what the coach publishes). When the program has changed since it was last sent, the page shows **"Changes not sent to N clients"** with **Publish changes**.
- Publish changes updates every assigned client's **future** days (from today): changed workouts are rewritten, new program days are added, removed or moved ones follow. It never touches days already **done**, days in the **past**, or days the coach **changed on that client's calendar**. Each client's plan version goes up once.
- With the switch **off**, assigned clients keep what they were given; Publish changes is not offered.

**Program settings reach clients:** comments, messages, videos and how far back and ahead the client sees go to the client app through `coach_client.plan_trainings`.

**Every program can be assigned** (owner, 2 Dec 2026: no templates, no copies).

### 7.2 API

| Route | Who | Does |
|---|---|---|
| `GET /v1/coach/programs/:id/assignable?q=&coach=` | can see the program | Clients the caller may assign (head coach: gym; coach: own), with their current program and whether they have planned workouts after a date. |
| `POST /v1/coach/programs/:id/assign {clientIds, startDate, startFromDay?, onConflict}` | can see the program, and may coach each client | Creates one training per client (same batch id) and their published calendar items. `onConflict`: `replace` or `keep`. Up to 50 clients; 10 a minute per address (the API's rate limits count per address); audit row (program, batch, count; no names). |
| `GET /v1/coach/programs/:id/clients` | can see the program | Active trainings visible to the caller (a coach sees only their own clients), with progress. |
| `POST /v1/coach/programs/:id/clients/:trainingId/remove` | the client's coach or the head coach | Ends the training; removes future items not changed by hand; audit row. |
| `POST /v1/coach/programs/:id/publish-changes` | can edit the program | Sends the program's changes to every active training that follows the program. Returns how many clients were updated. |
| `PATCH /v1/coach/programs/:id` (existing) | can edit | Gains `syncToClients`. |

The calendar API (P2) marks an item `coach_edited_at` when a coach saves, moves or publishes changes to an item that came from a program.

### 7.3 Acceptance criteria (P4)

| ID | Criterion |
|---|---|
| AC-ASG-01 | Assigning a Standard program from Day 1 on 7 Dec puts Day 1 on 7 Dec, Day 3 on 9 Dec and week 2's Day 1 on 14 Dec, with the same workouts and rest days, published, for each chosen client. |
| AC-ASG-02 | Start from week 2, Day 1 puts week 2's Day 1 on the start date and leaves out week 1. |
| AC-ASG-03 | A Live program assigned from 7 Dec gives the client every program date from 7 Dec on, and a date added to the program later reaches them when changes are published. |
| AC-ASG-04 | Replace removes the client's planned (not done) workouts in the program's period before adding; Keep both adds beside them; done workouts are never removed. |
| AC-ASG-05 | Each assigned client's plan version goes up once per assign and once per Publish changes; other clients' versions do not change. |
| AC-ASG-06 | A coach can assign only to their own clients; the head coach to any client of the gym; archived clients and other gyms' clients are refused; a template cannot be assigned. |
| AC-ASG-07 | Assigning is limited to 50 clients a call and 10 calls a minute, and writes an audit row without names. |
| AC-ASG-08 | Clients on this program lists each active client with start date, week N of M and progress; a coach sees only their own clients there. |
| AC-ASG-09 | Remove ends the training, keeps past workouts and removes future ones that were not changed by hand. |
| AC-ASG-10 | After building changes, the program page shows "Changes not sent to N clients"; Publish changes updates future, not done, not hand-changed days for every client, and the notice goes away. |
| AC-ASG-11 | A day the coach changed on one client's calendar, a done day and a past day are left as they are by Publish changes. |
| AC-ASG-12 | A program day deleted in the builder disappears from clients' future days after Publish changes; a day moved in the builder moves on their calendars. |
| AC-ASG-13 | With "Send my changes to assigned clients" off, Publish changes is not offered and the API refuses it; clients keep what they had. |
| AC-ASG-14 | The client app's view `coach_client.plan_trainings` shows each client's active programs with the program's settings; it is not readable by the coach API role. |
| AC-ASG-15 | The program card's active clients and the Clients · N button follow assigns and removes. |
| AC-ASG-16 | The Assign dialog and the Clients dialog work by keyboard alone and axe finds no violations. |

### 7.4 Tests planned (P4)

- API (`api/test/program-assign.test.ts`, real database): AC-ASG-01 to 15.
- Web (Testing Library, MSW, axe): Assign dialog, Clients dialog, Publish changes notice, switch (AC-ASG-06, 08, 10, 13, 15, 16).
- Playwright (`e2e/program-assign.spec.ts`, stand-in API): assign to two clients, see Clients · 2, remove one.
## 8. Open points

1. ~~Who sees which program~~: answered 1 Dec 2026 (section 1).
2. P2: which set fields the editor shows: proposed in section 5.4, to confirm.
3. P4: archiving a program with active clients (proposed in CW-ADR-038: their trainings and calendars stay; Publish changes and Assign are no longer offered).
4. The ⋯ card menu and the Archive and Undo flow are not on a board.
5. Template data: format and number of programs the owner will supply.
6. Handing over the head coach role hides the former head coach's programs from other coaches (section 1). Confirm that is wanted, or say whether programs should stay visible (for example by marking them "shared with the team").
7. ~~Movement patterns~~: answered 1 Dec 2026, free text per gym (5.0).
8. ~~Coach note video~~: answered 1 Dec 2026, with the calendar work.
9. The client repo: who builds the phone's read path through `coach_client` and the "has anything changed?" call, and which database role reads the views.
10. Rep ranges ("8–12") are not in the program model; templates keep the range in the note. Add a `reps_max` to sets if coaches need it shown as a range.

## 9. Built (P1), 1 Dec 2026

- API: `api/src/routes/programs.ts` (list, create, get, update, copy, archive, restore), three error codes in `api/src/errors.ts`, the Programs count in `api/src/routes/summary.ts` now follows the visibility rule. Tests: `api/test/programs.test.ts` (18 tests: AC-PRG-01 to 16, 19, 21, 22).
- Web: `src/features/programs/` (page, card, dialogs, program page, queries, labels), routes `src/routes/_app/programs.index.tsx` and `programs.$programId.tsx` (the old placeholder `programs.tsx` is removed), types in `src/lib/api.ts`. Tests: `src/features/programs/programs.test.tsx` (16 tests with axe).
- Playwright: `e2e/programs.spec.ts` (8 tests: create, filter and URL, archive and Undo, axe, 4 widths), programs added to the stand-in API `e2e/support/fake-api.ts`.
- One change from the board: the owner's initials badge uses the avatar orange instead of the board's orange on peach, which failed contrast (4.44:1, needs 4.5:1).
- Manual test sheet: `docs/MANUAL_TESTS_D08.md`.

## 10. Built (P2), 1 Dec 2026

- Migration `api/migrations/0018_workouts_publish_and_sync.sql` (CW-ADR-037). Not applied to the shared database.
- Exercise search: `api/src/workouts/exercise-search.ts`, `api/src/routes/exercises.ts`. Tests `api/test/exercises.test.ts` (AC-WRK-01 to 05, 17).
- Workout content: `api/src/workouts/content.ts` (real exercises only, letters, lb to grams, patterns, read and write for program workouts and calendar items).
- Calendar workouts API: `api/src/routes/calendar.ts` (list, create, get, save, publish, publish range, discard, move, copy, delete, restore). Tests `api/test/calendar.test.ts` (AC-WRK-06 to 09, 16 to 25). Compliance numbers in `api/src/routes/client-summary.ts` now count only published, not deleted items.
- Web: `src/features/workouts/` (exercise picker, workout editor, working copy rules, prescription text, search hook), types in `src/lib/api.ts`, dnd-kit added (CW-D-09). Tests `prescription.test.ts`, `workout-editor.test.tsx` (AC-WRK-10 to 16). Development preview at `/dev-workout` (signed in, local only).
- Found while testing and fixed: screen readers would have read "Vary by setfor Bench press" (a space inside a hidden span is dropped from the accessible name); the Sets box could not be emptied while typing.
- Migration 0018 applied to the shared database on the owner's instruction, 1 Dec 2026 (all 45 existing calendar items marked published).
- For the calendar developer: mount `WorkoutEditor` with a save function that calls `PUT /v1/coach/clients/:id/calendar/:itemId`, show `state` (Draft, Published, Unpublished changes) and offer Publish and Discard changes.

## 11. Ready-made programs loaded

| Program | Source | Seed file |
|---|---|---|
| 6-Week Full-Body Hypertrophy (Standard, Beginner, 6 weeks, 5 days a week) | The coach's document "6-Week Full-Body Hypertrophy Program", supplied by the owner on 1 Dec 2026 | `api/seed/programs/6-week-full-body-hypertrophy.sql` (`npm run seed:programs`), one copy per gym listed in the file (`target_gyms`: **Test Gym** and **Atom Pace**, owner 2 Dec 2026), each owned by that gym's head coach and with its own id; first loaded as a template on 1 Dec. Re-running writes a gym's copy again only while it is unedited and has no clients, tested by `api/test/seed-programs.test.ts`. |

How the document was mapped, to check with the coach:
- Mon, Wed, Fri: Sessions A, B, C, five exercises each, with the warm-up text and RPE 8. Tue: Moderate Cardio (incline walk, 30 min). Sat: Long Aerobic Cardio (Easy Run Zone 2, 45 min). Thu: rest day "Active recovery, rest or sport". Sun: rest day "Full rest".
- **Rep ranges:** the program model holds one number of reps, so "3 x 8–12" is 3 sets of 8 with "3 × 8–12" at the start of the exercise note; "2–3 x 12–15" is 3 sets of 12 with "2–3 sets of 12–15" in the note. A rep range (reps from–to) would need a new column (open point 10).
- **Not in FitSphere's list under the document's name**, so the closest real exercise is used: "Dumbbell Bicep Curls" → Alternating Dumbbell Curl; "Hanging Knee Raises or Plank" → Hanging knee raise, with "or hold a forearm plank for 30–45 s" in the note (the list has no plain forearm plank); "Standing Calf Raises" → Calf Raise; "Lat Pulldown" → Lat Pulldown (Wide Grip).
- Weeks 1–6 have the same sessions; week names (Technique & baseline, Rep progression, Load progression) and each workout's note carry the double-progression plan.

## 12. Built (P3), 1 Dec 2026

- API: `api/src/routes/program-builder.ts` (days by week or date range, add, save, move, copy, delete; weeks add, rename, delete with renumbering, copy to a new week or beside an existing one). Each write raises `programs.version`. Tests `api/test/program-builder.test.ts` (11 tests, AC-BLD-01 to 15).
- Web: `src/features/programs/program-builder.tsx` and `builder-queries.ts`, mounted on the program page. Tests `program-builder.test.tsx` (10 tests with axe).
- Playwright: `e2e/program-builder.spec.ts` (7 tests: build and copy a week, move by keyboard and Undo, axe with the editor open, 4 widths); the stand-in API now answers the builder and the exercise search.
- Changes from the board, for the owner: the workout editor opens in a side panel instead of inside the day column (a column is about 150 px wide at 1280 px, too narrow for the editor); on screens narrower than the seven columns need, the board scrolls sideways inside its box.
- Found by the browser accessibility check and fixed: the add button's visible text was not part of its name (WCAG 2.5.3); the week tabs read as "Week 1Build"; a skipped heading level.

## 13. Built (P4), 1 Dec 2026

- Migration `api/migrations/0019_assign_and_sync.sql`: `calendar_activities.program_day_id` and `coach_edited_at`, `programs.sync_to_clients`, a pause for the plan-version trigger during a whole assign or publish (`coach.defer_plan_bump`) with `coach.bump_plan_version_for()` to raise each client once, and the view `coach_client.plan_trainings`. **Not applied to the shared database yet** (`npm run migrate` in `api/` when the team agrees, as with 0018).
- API: `api/src/routes/program-assign.ts` (assignable, assign, clients, remove, publish changes); `programs.ts` gains `syncToClients` and `pendingClients`; `calendar.ts` marks a coach's own changes to a program workout (save, move, delete). Tests `api/test/program-assign.test.ts` (13 tests, AC-ASG-01 to 15).
- Web: `src/features/programs/assign-dialogs.tsx` (Assign program, Clients on this program) and the "Send my changes to assigned clients" bar with **Publish changes** on the program page. Tests `program-assign.test.tsx` (9 tests with axe).
- Playwright: `e2e/program-assign.spec.ts` (assign two, list, remove one, axe); the stand-in API answers the assign calls.
- Rate limits count per address (the API's existing setting), not per person; the spec says so now.
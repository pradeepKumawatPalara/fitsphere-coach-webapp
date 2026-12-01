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
| distance × time, cardio machine | sets, distance, duration, rest |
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

A workout the client has marked **done** cannot be edited, moved or deleted (`409 WORKOUT_DONE`).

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
2. P2: which set fields the editor shows: proposed in section 5.4, to confirm.
3. P4: what archiving a program with active clients does (keep their trainings, or ask to remove them).
4. The ⋯ card menu and the Archive and Undo flow are not on a board.
5. Template data: format and number of programs the owner will supply.
6. Handing over the head coach role hides the former head coach's programs from other coaches (section 1). Confirm that is wanted, or say whether programs should stay visible (for example by marking them "shared with the team").
7. ~~Movement patterns~~: answered 1 Dec 2026, free text per gym (5.0).
8. ~~Coach note video~~: answered 1 Dec 2026, with the calendar work.
9. The client repo: who builds the phone's read path through `coach_client` and the "has anything changed?" call, and which database role reads the views.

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
- For the calendar developer: mount `WorkoutEditor` with a save function that calls `PUT /v1/coach/clients/:id/calendar/:itemId`, show `state` (Draft, Published, Unpublished changes) and offer Publish and Discard changes.

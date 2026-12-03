# CW-ADR-044 · Dashboard: tasks, live feed, touchpoint goal and card layout (D09.3)

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-44 in `docs/DECISIONS.md` |
| **Date** | 2 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D09.3: Today's to-do (manual and automatic tasks), the Live feed, the touchpoints card and its goal, and the Dashboard's layout. Spec: `docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md`. |
| **Risk tier** | Medium (the feed shows client health data to coaches; tasks may name clients; nothing writes to a client's calendar) |

## Context

The tracker's D09.3 asks for tasks (manual and automatic) with Add task, a live feed with expandable items, a touchpoints card and goal setting; acceptance: "automatic tasks clear when fixed; reaction counts as touchpoint". The requirements document names only Needs attention for the Dashboard; the Dashboard owner confirmed on 2 Dec 2026 that tasks, the feed and touchpoints are MVP (spec O10). The work must not rebuild anything the Clients tab (Unnati) or the Programs tab (Mudit) owns, and where a Dashboard choice overlaps theirs, their decision wins. Existing tables: `coach.coach_tasks`, `coach.gym_settings` (weekly goal, week start), `coach.audit_log` (touchpoints, CW-ADR-029), `coach_read.meals` and `coach_read.workouts` (client logs, CW-ADR-028). Chat is out of the MVP (CW-D-19).

## Options considered

Two choices shape the build; the rest are product answers recorded under Decision. Security, privacy and legal pass for every option below. Scores are 1 to 5, weighted Security 20 %, Maintainability 20 %, Reliability 15 %, Performance 15 %, Scalability 10 %, Cost 10 %, Integration 10 %; they are a proposal for the owner to review.

**1. Automatic tasks ("clear when fixed")**

| Option | Sec | Maint | Rel | Perf | Scal | Cost | Integ | Weighted |
|---|---|---|---|---|---|---|---|---|
| A. Worked out each time the list loads, from the facts (as Needs attention is) | 5 | 4 | 5 | 3 | 3 | 5 | 4 | **4.20** |
| B. Stored rows, made and cleared by a scheduled job | 5 | 3 | 3 | 5 | 5 | 3 | 3 | 3.90 |
| C. Stored rows, made and cleared by the Programs code on each change | 5 | 2 | 3 | 5 | 4 | 4 | 2 | 3.60 |

A cannot go stale (a task disappears the moment its cause is fixed) and needs no job or change in another tab's code. B and C can show a fixed problem until the next run, and C puts Dashboard logic into the Programs tab.

**2. A finished workout's time in the feed (open point O4)**

| Option | Sec | Maint | Rel | Perf | Scal | Cost | Integ | Weighted |
|---|---|---|---|---|---|---|---|---|
| A. The client's logged workout, paired as the Clients tab's workout results pair them (D07.1) | 5 | 3 | 3 | 4 | 4 | 5 | 5 | 4.05 |
| B. A done time saved on the calendar item (`calendar_activities.done_at`) | 5 | 4 | 5 | 4 | 4 | 4 | 2 | **4.15** |

**Architect note:** B scores higher (exact time, no pairing), but `coach.calendar_activities` and the "mark done" path belong to the Clients tab, and the Dashboard owner's rule is that their decision wins. A is built now because it reuses the rule already on main and needs no schema change; if Unnati adds B (or the phone sends `plan_activity_id`), the feed's query changes and nothing else does.

## Decision

1. **Manual tasks** live in `coach.coach_tasks` and belong to the person who added them; nobody else sees or changes them, the head coach included. Text 1 to 300 characters, optional due date and client (an active client the person can see).
2. **Ticking selects**: one or more ticked tasks show a bar with **Mark as done** (or **Move back to To do** in Done). Each manual task has **Edit** and **Delete** (with Undo). Done keeps the last 7 days. Tasks are not touchpoints and write no audit row.
3. **Automatic tasks** follow option 1A. The MVP has one: **"Program ending soon"**, for an active **Standard** program whose last day (the Programs tab's `lastDate()`) is within **7 days** with no next program; never for **Live** programs. Marking it done hides it for that person for that training: a hidden done row in `coach.coach_tasks` using its existing `automatic` column, with the key as its text (no new column). It is **not** a Needs-attention alert (this replaces CW-ADR-039, C3).
4. The **Live feed** shows workouts clients finished and meals they logged in the last 7 days, newest first, 10 at a time on a cursor; it follows the "Showing" switcher and the header search; a Type filter picks Everything, Workouts or Meals. A workout's time follows option 2A.
5. **Reactions only on feed workouts**, all six the database allows, through the Clients tab's conversation feature (D07.2), which writes the touchpoint (`reaction.add`). Meals take no reactions.
6. **One weekly touchpoint goal for the whole gym** (0 to 50; 0 = no goal) and the day the week starts, **changed only by the head coach**, audited as `gym.settings` (not a touchpoint).
7. **Message on the touchpoints card is a placeholder only** (Dashboard owner, 3 Dec 2026, to match design Main2): each row shows "Last contact N days ago" and a Message button that does nothing and says "Messaging is coming soon" (chat stays out, CW-D-19). The row has no "Open calendar" button. The demo step "message from touchpoints" stays removed.
8. **Needs attention** with several filters shows clients with **every** ticked alert (before: any), counts follow the ticked filters, and a visible **Clear filters** button clears them.
9. **Layout:** the same structure at every width from 768 px (four tiles in one row; to-do and feed always beside Needs attention). Needs attention is one fixed height; the touchpoints card, to-do and feed are fixed height when they have items; all four scroll inside and load more at their bottom.
10. Anything the Clients or Programs tab covers is **reused, not rebuilt**, and their decisions win where they overlap.

## Why

- Each person's tasks are their own working notes; sharing them would need rules nobody asked for.
- Working out automatic tasks when read is the simplest way to make "clear when fixed" always true (option 1A).
- One gym-wide goal fits the table that already exists and the head coach's role over gym settings.
- Reusing the Clients tab's pairing, conversation and results keeps one source for each behaviour.
- The layout answers the Dashboard owner's request for one structure on every screen and cards that do not grow without limit.

## Rejected

- Automatic tasks as stored rows (options 1B, 1C).
- Other automatic tasks for the MVP: "invite not accepted" (the Clients tab lists invited clients), "plan ends" (already a Needs-attention alert), "review check-ins" (out of the MVP).
- A goal per coach or per client (new columns and screens; not asked for).
- A client picker in the feed (does not scale; the header search does the job).
- Chat or a general message from the touchpoints card (out of the MVP).

## Consequences

- **No migration**: a marked-done automatic task reuses `coach_tasks.automatic` (decided 2 Dec 2026), so nothing waits on the `0021` checksum fix of the shared database. Manual-task queries filter `automatic = false`.
- `lastDate()` in `api/src/routes/program-assign.ts` is exported (one word, no behaviour change; Dashboard owner's OK, Mudit told) so the Dashboard reuses the Programs tab's end-day rule.
- D09.2 behaviour changes: combined filters now mean "every"; its tests were updated (REQ-013).
- If the pairing rule in `calendar-results.ts` changes, the feed's query must change with it (both cite each other).

## Related decisions

CW-D-19 (MVP scope), CW-D-20 (roles, Proposed), CW-D-28 (read views), CW-D-29 (touchpoint formula, Proposed), CW-D-38 (assign and sync), CW-D-39 (Needs attention, Proposed; C3 replaced by point 3).

## Open points

O4 (Unnati to confirm the feed may use her pairing), O7 ("Last contact": her Clients list or a Dashboard request), O12 (a meal view in her calendar, which the feed would reuse), `lastDate()` export (Mudit), and the owner's agreement to the spec's acceptance criteria (REQ-009).

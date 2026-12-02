# CW-ADR-042 · Habits live in the calendar, added like workouts

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-42 in `docs/DECISIONS.md` |
| **Date** | 2 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | D08.2 Habits: where a coach adds, edits and sees client habits. Tables `coach.lifestyle_targets` and `coach.habit_logs` (migration 0005). |
| **Risk tier** | Medium (non-clinical lifestyle data about a person) |

## Context

Habits are extra daily targets (water, mobility, no screens at night) with a target, unit, range, reminder and repeat. The product doc (4.6) says they show in the calendar's Lifestyle view. Three layouts for a separate Habits view were drawn first; the user then asked to keep the calendar's existing design and build the habit screens on top of it.

## Options considered

| Option | Result |
|---|---|
| A. Habit as an add option in the hover menu, assigned in a side drawer, shown in the day columns (proposed; boards 02g · 1 to 3) | Same pattern the coach already uses for workouts; no new view to learn; calendar design unchanged. |
| B. A separate Habits view or tab (weekly grid, cards, or day columns) | A second place to look; changes the calendar toolbar. Not chosen. |

Security, privacy and legal pass for both. Scores are for the owner to review; the user chose A on 2 Dec 2026.

## Decision

1. **Habit** is a fifth option in the empty-day menu (Workout, Rest day, Habit, Program, Paste).
2. Choosing it opens a side drawer, built like the workout drawer, to assign the habit: name, note, target, unit, range, repeat, weeks, reminder time and days.
3. Assigned habits show in the day columns under the workout, in the same card style and status words (Met, Under, Due today, Planned).
4. The calendar's existing design, including the Training / Habits and targets switch, is not changed.

## Why

It reuses the pattern the coach already knows for workouts and keeps the approved calendar design intact.

## Rejected

A separate Habits view (option B).

## Consequences

- The calendar API (CW-ADR-037) and the client-app read function (CW-ADR-040) do not carry habits yet; a habits API and a client read contract are still to be designed, the second with the client team.
- Hover toolbar actions (edit, copy, move, delete) and multi-select must cover habit cards as they do workouts.

## Related decisions

CW-D-37 (calendar workouts), CW-D-40 (client read functions), CW-D-41 (visibility window).

## Open points

The "met" rule (inside target ± range), whether an unlogged day counts as missed, reminder days (the table has the repeat rule only), and how the client app reads habits and gets reminders. The results drawer (click a habit card: this week, current run, 30-day chart, what the client logged) is built; its numbers come from the habits list API, so it needs no new endpoint.

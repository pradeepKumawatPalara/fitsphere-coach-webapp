# CW-ADR-041 · How far the client sees: the program's visibility settings

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-41 in `docs/DECISIONS.md` |
| **Date** | 2 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | D06.4; migration 0021, on top of 0020 (CW-ADR-040). Changes what `coach.client_workouts_v1` returns, not its shape. |
| **Risk tier** | High (coaching data about a person) |

## Context

D06.4 is "Calendar setting: how far ahead the client can see". Program settings (D08.3) already hold "Show past workouts" (All, last 30, 14, 7 days, None) and "Show upcoming" (All, This week only, next 14, 30 days) in `coach.programs.show_past_days` and `show_upcoming_days`, and `coach_client.plan_trainings` carries them, but the function the phone reads ignored them.

## Options considered

| Option | Result |
|---|---|
| A. Apply the existing per-program settings inside `client_workouts_v1` (proposed) | One setting, no duplicate to keep in step, one place applies it for every reader. |
| B. A new per-client setting on `gym_clients` | A second setting that could contradict the program's; more to build and explain. |

Security, privacy and legal pass for both. Scores are for the owner to review; the owner chose A on 2 Dec 2026 (rules 1 to 3 below also confirmed that day).

## Decision

1. The client sees days from `today - show_past_days` to `today + show_upcoming_days - 1` (always including today): "upcoming 7" is today and the next 6 days, "past 0" is nothing before today.
2. `null` means all. A client on several active programs gets the most generous (all beats any number); with no active program there is no limit.
3. It applies to every published day of the client, including workouts added by hand.
4. "Today" is the client's own: `gym_clients.time_zone`, else the gym's `timezone` (proposed by Claude, not yet confirmed).
5. The plan version rises when a program's two settings change, and when a training starts, ends, changes program or is deleted.

## Why

It reuses what the Programs developer already built and shipped in the UI, and it keeps every limit in the database function the phone reads, so no reader can skip it.

## Rejected

A per-client setting (option B).

## Consequences

- Some clients see fewer days than before; the shape of the answer is unchanged. The client team must be told before this reaches production.
- The version does not move at midnight, so the phone must ask again on a new day for the window to slide. Until it does, a cached plan can show a day that has just left the window.
- The coach's client calendar shows the same window (`visibleFrom`, `visibleTo` in the calendar overview).
- `api/test/client-contract-stub.sql` (the client team's standalone copy) is not changed here; it is theirs to adopt.

## Related decisions

CW-D-40 (the functions), CW-D-37 (Publish and the plan version), D08.3 Program settings.

## Open points

Rule 4 (time zone) is Claude's proposal. Whether a program with `show_upcoming_days = 0` should mean "today only" (as built) or hide today too.

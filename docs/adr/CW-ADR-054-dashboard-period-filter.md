# CW-ADR-054 · The whole Dashboard follows a start and an end date

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-54 in `docs/DECISIONS.md` |
| **Date** | 4 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Calendar periods were chosen in chat on 4 Dec 2026; later the same day the owner dropped the Today / Month / Year control: the Dashboard is weekly only, the To-do list included, with weekly tasks made from the cards. |
| **Scope** | The Dashboard header control, the four KPI cards, Needs attention and the Live feed. Builds on CW-ADR-039 (Needs-attention rules) and CW-ADR-029 (today never counts against a client). |
| **Risk tier** | Medium (reads client data; no new personal data is stored) |

## Context

The four KPI cards and Needs attention describe how each client stands right now. The owner wants one filter for the whole Dashboard so a coach can look at Today, this Week, this Month or this Year.

## Options considered

| Criterion (weight) | A. Calendar periods; the existing rules judged inside the period (proposed) | B. Rolling windows (last 7 / 30 / 365 days) | C. New, separate period metrics |
|---|---|---|---|
| Security (20%) | 5 (same scope and access) | 5 | 5 |
| Maintainability (20%) | 4 (one rule set with an optional period) | 4 | 2 (two rule sets to keep in step) |
| Reliability (15%) | 4 | 4 | 3 |
| Performance (15%) | 3 (a year loads a year of workouts and meals, in chunks of 100 clients) | 3 | 3 |
| Scalability (10%) | 3 | 3 | 3 |
| Cost (10%) | 4 | 4 | 2 |
| Integration (10%) | 5 (same API route, one extra parameter) | 5 | 3 |
| **Weighted** | **4.1** | **4.1** | **3.0** |

Scores are a proposal for the owner to review. The owner chose calendar periods (A).

## Decision

**Update 2, 4 Dec 2026 (owner):** the week-only version was replaced by a **start date and an end date** in the Dashboard header (it opens on the current gym week; at most 366 days). The API takes `from` and `to` (both or neither) on the alerts, feed and tasks endpoints instead of `period`. A range in the past is judged as it stood when it ended; a plan counts when its last day falls inside the range. My Task: To do holds open tasks due by the end date (overdue and undated included); Done holds tasks done inside the dates. Follow-up tasks are keyed `follow_up:<rule>:<from>:<to>`. The search box moved from the header into Needs attention and narrows that list only. Touchpoints stays on the gym week (its goal is weekly).

**Update 1, 4 Dec 2026 (owner):** the Today / Week / Month / Year control was removed. Every part of the Dashboard shows the current week; the API still takes `period` and the web app always sends `week`. The **To-do** list now holds this week's work (tasks due by the week's last day, overdue and undated ones included). It also gets **weekly tasks** made from the cards: "Follow up: 7 clients missed workouts in a row", "…have workouts not logged", "…have not weighed in", one per card with clients, due on the week's last day, keyed `weekly:<rule>:<week start>`, gone when nobody is left, and per person (a coach sees only their own clients). "Plans ending" has none: "Program ending soon" already gives one task per client. The two columns always end at the same height.

Original proposal: one control in the Dashboard header; Week the default. A period is the calendar period that holds today in the gym's time zone: the week starts on the gym's week-start day, the month on the 1st, the year on 1 January. The API takes `period=today|week|month|year` on `GET /v1/coach/dashboard/alerts` and `GET /v1/coach/dashboard/feed`. Left out, both behave as before (the rules as they stand now; the last 7 days).

Inside a period the existing rules are judged on that period only:

- **Missed workouts**: the run of missed or unmarked workouts counts only from the period start.
- **Workouts not logged**: past workouts in the period that nobody marked.
- **No food logged, training under 50%, nutrition under 50%, protein**: judged over the days of the period; protein asks for the same threshold but never more days than the period has.
- **No weigh-in**: no weigh-in inside the period; a single day is too short, so Today never flags it.
- **Plans ending**: the current plan ends on or before the last day of the period (with no next plan).
- **Live feed**: activity since the first day of the period.

The **Touchpoints for this week** card stays weekly, because its goal is a weekly goal (CW-ADR-029).

## Why

Same rules, same words, same numbers as the list underneath, so a card always equals the rows it leads to.

## Rejected

- Rolling windows: "Month" would not mean the month, and the week would not follow the gym's week-start day.
- New period-only metrics: a second rule set to keep in step with CW-ADR-039.

## Consequences

- **Today is quiet by design.** Today never counts against a client (CW-ADR-029), so past-day rules (missed, not logged, no food, protein, weigh-in) show nothing; plans ending today do. Early in a week the same is true for rules that need at least 2 days.
- A Year view loads a year of workouts and meals for every client in scope (in chunks of 100). Watch its time on a large gym.

## Related decisions

CW-ADR-029 (compliance rules), CW-ADR-039 (Needs-attention rules).

## Open points

- Owner's name and approval date.
- Whether "Plans ending" should be "ends within the period" or "ends by the end of it" (built as: ends by the end of it, today or later).
- Whether Touchpoints should follow the period with a goal that scales (for example 4 a month).

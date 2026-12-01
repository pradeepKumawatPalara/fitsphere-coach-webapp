# CW-ADR-029 · Compliance, streak, touchpoint and next-due formulas

| | |
|---|---|
| **Status** | 🟡 Proposed. Revised 27 Nov 2026 with the owner's answers (an unanswered workout becomes **due**, not missed; protein is in nutrition %; days with nothing planned count in the streak; 10-minute touchpoint cap; head coach actions count); still awaiting the owner's formal approval |
| **Log entry** | CW-D-29 in `docs/DECISIONS.md` |
| **Date** | Nov 2026 |
| **Build authorised** | 30 Nov 2026: the user approved the formulas "as written" (recommended values for every open point) and asked for D04.1 to be built. The user did not state they are the business owner, so the status stays 🟡 Proposed until the owner's name and approval date are recorded. |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D04.1: the numbers shown for each client (training %, nutrition %, streak, touchpoint this week, next due) and the summary endpoint. Blocks AC-CLI-06 and F-05. |
| **Risk tier** | Medium (wrong numbers mislead coaches, but they are advisory; no money or access effect) |

## Context

D04.1 says "formulas in spec", but no document in this repo, the client app repo or the feature board defines them. `docs/ACCEPTANCE_CRITERIA.md` lists the streak rules as TBC and says they block the client list and "Needs attention". Project rule: do not guess business rules. This file is a **proposal to review**; the code is written against it only after the owner confirms or corrects it, and the same rules must be used by the phone and the web (CW-ADR-023: write them once, in a pure module with tests).

What the data already offers:
- `coach.calendar_activities` (`day`, `type` workout / meal / rest / lifestyle, `status` planned / done / missed).
- The client's own logs through `coach_read.workouts`, `meals`, `targets`.
- `coach.gym_settings.touchpoint_weekly_goal` (default 1) and `week_reset_day` (0 to 6, default 1), `coach.gym_clients.touchpoints_enabled`, `training_enabled`, `nutrition_enabled`, and `time_zone`.
- **Not available yet:** a link between a logged workout and the plan item it came from (`plan_activity_id` is a requested column in the client repo), and a "touchpoint" log. Section 4 says what is assumed instead.

## Owner's answers (27 Nov 2026) and what changed

| Question | Answer | Effect |
|---|---|---|
| Is ±15 % "on track" for nutrition? Does protein matter? | Yes, ±15 % counts as on track; asked for a recommendation on protein | ±15 % kept. **Protein is included** (the owner's later answer, below) |
| Rest days in the streak? | Rest days **count as streak days** | Section 3 rewritten |
| Which coach actions are touchpoints? | Every action a coach takes on the client's calendar: edit a workout or exercise, add water intake, nutrients, react, comment, and so on | Section 4 rewritten |
| Who marks a workout done or missed? | The client, in the client app. **Changed:** the first answer was "missed after 6 hours of the timer". The owner replaced it: **the system never marks a workout missed.** From the start of the next day, a planned workout the client did not mark is **due**, until the client marks it done or missed | Section 1, section 3, section 6 and "Who sets the status" below. The 6-hour timer rule is dropped |

Later answers, same day:

| Question | Answer | Effect |
|---|---|---|
| Which timer? | Already answered: there is no timer rule any more, a workout left unmarked becomes due | Timer dropped |
| Does a day with nothing planned pass through the streak? | **No: a day with nothing planned, like a rest day, counts as a streak day** | Section 3 |
| Cap touchpoint bursts at 10 minutes? | **Yes, apply the 10-minute cap** | Section 4 |
| Leave protein out of nutrition %? | **No, include it** | Section 2 |
| Does the head coach's action on another coach's client count? | **Yes** | Section 4 |

## Common rules (all formulas)

1. **A day** is a calendar date in the client's time zone, else the gym's, else `Asia/Kolkata`.
2. **Today is never counted against the client.** A planned item dated today counts only once it is done.
3. **Windows** (7, 30, 90 days) end today and never reach before the date the client joined the gym (`gym_clients.started_at`) or before the first plan item. A short window is not padded with empty days.
4. **No plan means no number.** When there is nothing to measure, the value is `null` ("No plan"), never 0 %.
5. A module is skipped when its flag is off (`training_enabled`, `nutrition_enabled`, `touchpoints_enabled`): the value is `null`.
6. Percentages are whole numbers, rounded half up.

## 1. Training % (7 / 30 / 90 days)

- **Counted items:** workout activities (`type = 'workout'`) of the client with `day` in the window and `day < today`, plus today's workout if it is already done.
- **Done** = the client marked it done in the client app. **Missed** = the client marked it missed in the client app. **Due** = a planned workout whose day has ended and which the client has not marked either way (see "Who sets the status" below). Rest and lifestyle items are not counted.
- **Training % = done ÷ (done + missed + due) × 100.** A due workout is not done, so it lowers the percentage until the client marks it done. This is a recommendation (owner to confirm, open point 9): if due items were left out, a client could keep a high percentage by never answering.
- Example (7 days): 5 planned workouts in the past days: 3 done, 1 marked missed, 1 due (not marked), plus one planned for today and not done yet → 3 ÷ 5 = **60 %**; today's item is ignored until done. If the client then marks the due one done, it becomes 4 ÷ 5 = **80 %**.

## 2. Nutrition % (7 / 30 / 90 days)

- **A nutrition day is on track** when the client logged at least one meal that day **and** both of these hold:
  - **Calories:** if a daily calorie target exists (`targets` kind calories), the logged kcal is within **±15 %** of it. With no calorie target, this check is skipped.
  - **Protein (included by the owner):** if a daily protein target exists, the logged protein is **at least 85 % of it**. With no protein target, this check is skipped. There is no upper limit on protein.
- **Counted days:** every day in the window before today, plus today if already on track.
- **Nutrition % = on-track days ÷ counted days × 100.**
- Example (7 days): target 2,000 kcal; 4 days logged between 1,700 and 2,300, 1 day logged 3,100, 2 days nothing logged → 4 ÷ 7 = **57 %**.
- The 85 % protein threshold is my proposal (the owner said to include protein but gave no number); confirm it (open point 8). The "protein under target" alert in Needs attention has its own, separate threshold.
- Second example (same 7 days, protein target 150 g): of the 4 days within the calorie band, 3 reach at least 127.5 g of protein, so 3 ÷ 7 = **43 %**.

## 3. Streak

Owner's rule: **rest days count as streak days.**

- **Streak** = the number of consecutive days, ending today or yesterday, on which the client did **not miss a planned workout**.
- Counting starts on the day the client joined the gym (`gym_clients.started_at`).
- A day counts **+1** when it is a **done workout day**, a **rest day** (a `rest` activity), or a day with **nothing planned at all** (the owner's rule: these days count as streak days).
- Consequence the owner accepted: a client with no plan at all still builds a streak from the join date, because empty days count. Only a missed or due workout stops it. (If this looks wrong on real data, start counting at the first planned item: open point 9.)
- A planned workout that is **missed** (marked by the client) or **due** (its day ended and the client has not marked it) **resets the streak to 0**. Because the streak is worked out each time from the current marks, marking a due workout **done** later restores the streak; marking it missed keeps it reset. This is a recommendation (owner to confirm, open point 9).
- Today: if its workout is not done yet, it neither counts nor breaks; once done it counts +1. A rest day today counts +1.
- **Best streak** = the longest such run since the client joined.
- Example: Mon done (1), Tue rest (2), Wed done (3), Thu done (4), Fri missed or due (back to 0), Sat done (1), Sun (today) not done yet → streak **1**, best **4**. If Friday is later marked done, the same data gives streak **6** and best **6** (Mon to Sat, rest day included, today still pending).
- The streak is about workouts and rest only. Meals do not extend it.

## 4. Touchpoints this week

Owner's rule: **every action a coach takes on the client's calendar is a touchpoint.**

- **Qualifying actions** (by any coach of the gym, including the head coach, on that client's calendar): add, edit, move, copy or delete a workout or its exercises; add or edit a meal or nutrients; add or edit a lifestyle target such as water intake; add or change a training or plan item; react; comment on an activity or result.
- **Not counted:** private notes the client cannot see, anything the client does, and automatic changes by the system (a training that fills the calendar is one action by the coach who added it, not one per day).
- **Week** starts on `gym_settings.week_reset_day` (default Monday) at 00:00 in the gym's time zone.
- **Value:** the number of qualifying actions this week. **Goal** = `touchpoint_weekly_goal`. **Met** when value ≥ goal; goal 0 means "no goal".
- **Source:** each qualifying action must leave a record. The calendar endpoints (later tasks) write one row per action to `coach.audit_log` (actor, client, action name `calendar.*`, `lifestyle.*`, `comment.*`, `reaction.*`, time). This module only counts those rows. Until those endpoints exist the count is 0.
- **10-minute cap (owner's decision):** the first action by a coach on a client opens a 10-minute window. Every further action by **that coach on that client** inside the window counts as part of the same touchpoint. The next action after the window closes starts a new touchpoint and a new window. Different coaches, and different clients, are counted separately. Example: a coach edits 10 exercises in 6 minutes: 1 touchpoint; the same coach edits again 25 minutes later: a 2nd touchpoint.
- **Head coach:** the head coach's actions on any coach's client count, the same as the client's own coach.

## 5. Next due

- The **earliest item with `status = 'planned'` and `day ≥ today`** of type workout or meal, tie-broken by `position`.
- Returned as type, title and date; `null` when nothing is planned ("Nothing planned").
- It does not skip items the client could have done early, and it does not include rest or lifestyle items.

## 5b. Due workouts

- **Due count** = planned workouts on days before today that the client has not marked done or missed. **Oldest due** = the date of the oldest one.
- Due workouts never turn into missed by themselves. Only the client marks them done or missed. They stay due until then, however old.
- The due count feeds the "training due" Needs-attention alert (D09.2) and the Overdue label in the design.
- Whether a coach may mark a due workout missed for the client is open (open point 10).

## 6. Summary endpoint (proposed shape)

`GET /v1/coach/clients/:clientId/summary`, scoped to the caller's gym and role (a coach sees only their own clients, an admin the whole gym), returns:

```json
{
  "training": { "d7": 60, "d30": 72, "d90": 68 },
  "nutrition": { "d7": 57, "d30": 61, "d90": null },
  "streak": { "current": 1, "best": 3 },
  "touchpoints": { "thisWeek": 1, "goal": 2, "met": false },
  "nextDue": { "type": "workout", "title": "Upper A", "day": "2026-11-30" },
  "due": { "count": 1, "oldestDay": "2026-11-24" },
  "asOf": "2026-11-27"
}
```

`null` means "not measurable" (see rule 4 and rule 5). Days are `YYYY-MM-DD`. The list endpoint (D04.4) reuses the same module for the streak column.

## Options considered

| Option | Verdict |
|---|---|
| A. Compute on request from the planned items and logs, in a pure module (proposed) | Simple, always current, one place for the rules, testable with fixed dates; cost is a query per client, fine at gym size with indexes on gym, client and day |
| B. Store the numbers in a table updated by jobs | Faster lists, but stale numbers, a job to run and a second source of truth; revisit only if lists become slow |

Security, privacy and legal pass for both (no new personal data). Scores are left for the owner to review.

## Decision (proposed)

Adopt sections 1 to 6 as the rules for D04.1, computed on request (option A), in one pure module with tests built from the worked examples above, run against fixed dates and time zones.

## Why

The rules are the simplest that match the data we already have, never penalise a client for an unmeasured or in-progress day, and give a coach a number that can be explained in one sentence.

## Rejected

- Counting today as missed, or treating rest days as streak days: both punish or flatter the client for days with no work to do.
- Showing 0 % for a client with no plan: it reads as failure.
- Storing the numbers (option B): not needed yet.

## Consequences

- The Android app and the web app must give the same numbers; add a test that compares both on the same data (CW-ADR-023).
- Training %, streak and the due count depend on the client marking workouts done or missed (see "Who sets the status"). A client who never answers shows a growing due count, a falling training % and a reset streak, not a string of misses.
- Touchpoints need the calendar endpoints to write an audit row per coach action.
- Changing any rule later changes every client's numbers at once, so record the change as a new ADR.

## Related decisions

CW-D-19 (MVP scope), CW-D-23 (business rules written once), CW-D-25 and CW-D-28 (tenancy and read views), acceptance criteria AC-CLI-06 and F-05.

## Who sets the status (owner's decision, changed 27 Nov 2026)

**Owner's rule:** the client marks a workout done or missed in the client app. **The system never marks a workout missed.** When the next day starts, a planned workout the client has not marked becomes **due**, and stays due until the client marks it done or missed. This replaces the earlier "missed after 6 hours of the timer" rule, so the workout timer is no longer used.

| Situation | Effective status |
|---|---|
| Client marked it done (on the day or later) | done |
| Client marked it missed (on the day or later) | missed |
| Its day is today or later and the client has not marked it | planned (not counted yet) |
| Its day ended (the next day has started in the client's time zone) and the client has not marked it | **due** |

- "The next day starts" means midnight (00:00) in the client's time zone, else the gym's, else `Asia/Kolkata`.
- The status is **computed on read**, not by a job and not stored: `due` is simply "planned and the day has passed". The `calendar_activities.status` column keeps only the client's marks (`planned`, `done`, `missed`), so no schema change is needed for `due`.
- A late mark always wins: marking a due workout done or missed changes the numbers at once.

**Dependency:** this needs a change in the client app repo: send the plan item's id (`plan_activity_id`) with a done or missed result, so the coach app can match a logged workout to its plan item. The timer fields are no longer needed. Until that exists, no workout can be marked from the phone, so every past workout shows as due.

## Open points (owner to answer)

1. **Week start:** confirm Monday as the default `week_reset_day`.
2. **Windows:** confirm they end today and are not padded before the join date.
3. **Client app change:** who asks the client repo for `plan_activity_id` and the done / missed result, and when?
4. **Next day:** is "the next day starts" midnight in the client's time zone (proposed)?
5. **Due in the numbers:** a due workout counts against training % and resets the streak until the client marks it done (recommended). Or leave due out of both until the client answers?
6. **Coach action:** may a coach mark a due workout done or missed for the client? Proposed: not in the MVP; the coach sees it as due and follows up.
7. **Old due items:** should a due workout ever stop counting (for example after 30 days), or stay due until answered?
8. **Protein threshold:** 85 % of the protein target (proposed). Confirm the number, or use the gym's "protein under target" alert threshold.
9. **Streak start:** count from the join date even with no plan (the owner's answer), or only from the first planned item (my suggestion if empty-day streaks look wrong on real data)?

Resolved on 27 Nov 2026: timer (dropped), nothing-planned days (count), touchpoint cap (10 minutes), protein (included), head coach actions (count).

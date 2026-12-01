# Manual tests · D09.2 (Dashboard: Needs attention)

Written for the person who signs this task off. D09.2 stays "awaiting your test" on `docs/FEATURE_BOARD.md` until every step below passes and you tell Claude so (release sign-off is a business decision on recorded evidence, GOV-016). The rules being tested are in `docs/adr/CW-ADR-039-needs-attention-alert-rules-and-snooze.md`.

## 0. Before you start

| Step | What to do |
|---|---|
| 1 | In `api/`: `npm run migrate`, then `npm run seed`. |
| 2 | In `api/`: `npm run dev`. In the project folder: `npm run dev`, open http://localhost:5173 and sign in as the **head coach** (the email at the top of `api/seed/dummy-data.sql`). |
| 3 | Browser at 100% zoom, light mode. |

**What the seed shows.** Aisha Khan and Dev Patel are Neha Kapoor's clients. Dev stopped logging food 3 days ago and has not weighed in for 9 days. The seed's protein targets (94 to 134 g) are higher than its sample meals reach (at most 70 g a day), so **"Protein under target" and "Nutrition under 50%" show on most clients**. That follows the rules; the sample data is not realistic. Aisha's workouts are marked done or missed at random by the seed, so whether "Missed workouts in a row" shows for her depends on the day you seed.

**Optional: make the two rules the seed never triggers.** Paste into the Supabase SQL editor (affects only seed clients; `npm run seed:remove` then `npm run seed` undoes it):

```sql
-- Rule 2 "Workout not logged": leave Aisha's latest past workout unanswered
update coach.calendar_activities set status = 'planned'
 where id = (select a.id from coach.calendar_activities a join coach_read.client_names n on n.client_user_id = a.client_user_id
              where n.name = 'Aisha Khan' and a.type = 'workout' and a.day < current_date order by a.day desc limit 1);
-- Rule 8 "Plan ends soon": a plan for Meera that ends in 5 days
insert into coach.client_plans (gym_id, client_user_id, start_date, end_date, length_value, length_unit)
select c.gym_id, c.client_user_id, current_date - 9, current_date + 5, 2, 'weeks'
  from coach.gym_clients c join coach_read.client_names n on n.client_user_id = c.client_user_id where n.name = 'Meera Iyer';
```

## 1. The demo (row 38): expand Aisha, snooze Dev, switch to Neha

| # | Step | Expected |
|---|---|---|
| 1.1 | Open **Dashboard** | Four tiles; "Need you today" shows a number and short words ("1 no food · 1 no weigh-in…"). Needs attention lists clients with tags in words. |
| 1.2 | Click **Aisha Khan**'s row | It opens in place: Streak, Touchpoints, Training · 30d, Nutrition · 30d, Open calendar, Open profile. The chevron turns. Click again to close. |
| 1.3 | On **Dev Patel**'s row click the clock icon | A menu "Hide Dev's alerts until…" with Tomorrow, In 3 days, Next Monday (each with its date) and Pick a date…. |
| 1.4 | Choose **Tomorrow** | Dev leaves the list; "All" and every count drop by one; a message "Dev's alerts are hidden until …" with **Undo**. At the bottom: "Show 1 snoozed client". |
| 1.5 | Click **Undo** (or later: Show 1 snoozed client → Show now) | Dev is back. |
| 1.6 | Snooze Dev again, sign in as **Neha** in another browser | Neha still sees Dev: a snooze hides a client only from the person who set it. |
| 1.7 | As head coach, set **Showing** to **Neha Kapoor** | Only Neha's clients (Aisha, Dev…) in the list; "All", the filter counts and the tiles change to Neha's numbers; the Clients tile shows Neha's client count. |

## 2. Rules and counts

| # | Step | Expected |
|---|---|---|
| 2.1 | Each rule on its client | Dev: "No food logged 3 days" and "No weigh-in for 9 days" (or more), and **no** "Nutrition N%" tag (decision C2: "No food logged" replaces it). With the optional SQL: Aisha "Workout not logged", Meera "Plan ends in 5 days". Most clients: "Protein under target" and "Nutrition N% · 7 days" (see the note above). |
| 2.2 | Open **More filters** | Eight rules, each with a count. |
| 2.3 | Tick one rule, close the menu | The list shows exactly as many clients as that rule's count, each carrying that tag; the picked rule shows as a dark chip with its count. Repeat for every rule with a count above 0. |
| 2.4 | Tick two rules | Clients with either tag. Click **All** to clear. |
| 2.5 | Type a name in **Search clients** | The list narrows; the tiles do not change. |
| 2.6 | On Dev's row: ⋯ → Manage coaching services → switch Nutrition off, Save | Back on the Dashboard, Dev's food tag is gone; "No weigh-in" stays. Switch it back on. |

## 3. Row menu and roles

| # | Step | Expected |
|---|---|---|
| 3.1 | On a row click **⋯** | Manage coaching services, Open client profile, Send message (greyed, "Soon"), Move to another coach ("Head coach"). |
| 3.2 | Manage coaching services | The same dialog as on the Clients page. |
| 3.3 | Move to another coach | The same dialog as on the Coaches page; after moving, the row shows the new coach. |
| 3.4 | Sign in as a **coach** (Neha) | No "Showing" switcher; only her clients; no "Move to another coach" in ⋯; no first-visit steps. |
| 3.5 | Head coach of a team with no clients | The D03.3 "Let's set up…" steps still show above the tiles. |

## 4. Screen sizes and accessibility

| # | Check | Expected |
|---|---|---|
| 4.1 | Window about 768, 1024, 1280 and 1440 px wide | Same layout at every width; chips and row icons wrap, nothing overlaps or scrolls sideways. |
| 4.2 | Keyboard only (Tab, Enter, Space, Escape, arrows in menus) | Rows, chips, More filters, clock, calendar and ⋯ are all reachable with a visible focus ring; menus close with Escape. |
| 4.3 | Dark mode | Tags and counts still readable. |

## 5. Record your result

| Task | Steps | Result (Pass / Fail) | Date | Notes |
|---|---|---|---|---|
| D09.2 Needs attention | sections 1 to 4 | | | |

**When it passes:** tell Claude "D09.2 passed the manual test". **When a step fails:** write the step number and what you saw.

## 6. Automated checks you can run yourself

| What | Command (folder) | Expected |
|---|---|---|
| Alert rules, one case per rule at and under its threshold | `npx vitest run test/alerts.test.ts` (`api/`) | 29 passed |
| API: each rule on its test client, counts equal rows, roles, snooze | `npx vitest run test/dashboard-alerts.test.ts` (`api/`) | 12 passed |
| Dashboard screen | `npx vitest run src/features/dashboard` (project folder) | 31 passed |

On Windows, run these from PowerShell or a terminal whose path starts with a capital `D:\`; a lower-case `d:` path (Git Bash) loads vitest twice and every API test file fails with "Cannot read properties of undefined (reading 'config')".

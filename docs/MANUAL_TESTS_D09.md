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

---

# Manual tests · D09.3 slice S1 (Dashboard: Today's to-do, manual tasks)

Spec: `docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md` (sections 5.1, 7.1, 9). Set up as in section 0 above. Use the head coach and one coach account. Later slices (live feed, touchpoints card and goal, "Program ending soon") get their own sections when they are built.

## 7. The demo step: add a task

| # | Steps | Expected |
|---|---|---|
| 7.1 | As a coach, open the Dashboard. | "Today's to-do" shows "No tasks yet", a **Task** button and **To do 0 / Done 0**. |
| 7.2 | Click **Task**. Type "Swap Kabir's Mon–Wed sessions". Leave the due date (today). In **Client (optional)** type the first letters of one of your clients and pick them. Click **Add task**. | The dialog closes with "Task added". The task is under To do with the client's name in a pill and "Due today". To do shows 1. |
| 7.3 | Add a task with an empty text. | "Write the task." under the field; nothing is added. |
| 7.4 | Add a task, then in **Client** type the name of a client who belongs to another coach. | They are not offered. |
| 7.5 | Add three tasks with due dates yesterday, Friday and none. | Order: the overdue one first ("Overdue · …" in words), then by date, then the one with no date. |

## 8. Select, mark as done, edit, delete

| # | Steps | Expected |
|---|---|---|
| 8.1 | Tick two tasks. | They are only selected: a bar shows "2 selected", **Mark as done** and **Clear**. Nothing moves yet. |
| 8.2 | Click **Mark as done**. | Both leave To do; Done's count goes up by 2. Reload: they are still in Done. |
| 8.3 | Open **Done**, tick one, click **Move back to To do**. | It is back in To do. |
| 8.4 | On a task, open **⋯ → Edit**, change the text and due date, **Save**. | The row shows the new text and due line. |
| 8.5 | On a task, open **⋯ → Delete**. Within 10 seconds click **Undo** in the message. | The task disappears, then comes back with the same text, date and client. |
| 8.6 | Sign in as the head coach. | None of the coach's tasks are shown; the head coach sees only their own. |
| 8.7 | Archive a client who is named on one of your tasks (Clients tab), then come back. | The task shows "Former client" instead of the name. |

## 9. Screen sizes and accessibility (S1)

| # | Steps | Expected |
|---|---|---|
| 9.1 | Window at about 768, 1024, 1280 and 1440 px wide. | Same layout; the card fits its column; long task text wraps. |
| 9.2 | Keyboard only. | Task button, dialog fields, client results, checkboxes, Mark as done, To do / Done and the ⋯ menu all work with Tab, Space, Enter and Escape, with a visible focus ring. |
| 9.3 | Dark mode. | Pills, due lines and the selection bar stay readable. |

## 10. Record your result (S1)

| Task | Steps | Result (Pass / Fail) | Date | Notes |
|---|---|---|---|---|
| D09.3 S1 Today's to-do | sections 7 to 9 | | | |

## 11. Automated checks for S1

| What | Command (folder) | Expected |
|---|---|---|
| Tasks API: add, validation, roles, order, Mark as done, edit, delete, Done window, former client, limit, no audit row | `npx vitest run test/dashboard-tasks.test.ts` (`api/`) | 14 passed |
| To-do card | `npx vitest run src/features/dashboard/todo-card.test.tsx` (project folder) | 10 passed |
| Browser test of the demo (needs `npx playwright install` once) | `npx playwright test e2e/dashboard.spec.ts` (project folder) | 1 passed |

---

# Manual tests · D09.3 slice S2, S3 (meals) and the layout changes (spec section 5.6)

Set up as in section 0. Meals come from the seed data (`npm run seed` in `api/`), which logs breakfast, lunch and dinner for the dummy clients.

## 12. Touchpoint goal (S2)

| # | Steps | Expected |
|---|---|---|
| 12.1 | As the head coach, look at "Touchpoints for this week". | Under the heading: "Goal: 1 a week per client", and a ⚙ **Touchpoint settings** button. |
| 12.2 | Click ⚙, set **Weekly touchpoints per client** to 2 and **Week starts on** to Sunday, **Save**. | "Touchpoint settings saved"; the line reads "Goal: 2 a week per client". The Touchpoints tile and the list may change, because clients now need 2. |
| 12.3 | Open ⚙ again and type 51, Save. | "Enter a whole number from 0 to 50." Nothing is saved. |
| 12.4 | Set it to 0. | "No weekly goal"; nobody is listed for missing the goal. Set it back to 1 afterwards. |
| 12.5 | Sign in as a coach. | The goal line shows; there is no ⚙ button. |
| 12.6 | Look at the rows of "Touchpoints for this week". | Each row says "Last contact N days ago" (or "today", "yesterday"), or "No contact yet" for a client nobody has touched, then "0 of 1 this week". React to one client's workout in the Live feed: after a moment their row leaves the card. |

## 13. Live feed, meals (S3)

| # | Steps | Expected |
|---|---|---|
| 13.1 | Open the Dashboard. | The Live feed lists finished workouts and logged meals from the last 7 days, newest first: "2 hours ago · Workout" over "Rohan Sharma finished Push day", "4 hours ago · Meal" over "Meera Iyer logged lunch". An Everything / Workouts / Meals filter is beside the heading. |
| 13.1a | Click a workout headline; then pick **Workouts**, then **Meals** in the filter. | It opens with "Workout timer: … min" (when the client used the timer) and **Open in calendar**, which goes to that client's calendar. The filter shows only workouts, then only meals. A workout appears only if the client logged it in the app and it is marked done. |
| 13.1b | Open a workout in the feed. Then click **React and comment**. | In the row: the timer, a line such as "No reactions or comments yet", **React and comment** and **See sets and notes**, and the feed never scrolls sideways. The button opens a side panel over the Dashboard with the workout's name, the six reactions (Thumbs up, Thumbs down, Strong, On fire, Love, Celebrate), the comments and the writing box. Click Thumbs up: it shows 1, and if that client was in "Touchpoints for this week" they leave it, with no reload. Close the panel: you are still on the Dashboard and the row says "1 reaction". |
| 13.1c | Click **See sets and notes**. | The client's calendar opens with that workout's results drawer: sets against the plan and the client's notes. |
| 13.2 | Click a headline. | It opens: the food, calories and protein, and "Today so far: Calories … / … · Protein … / … g" (the target part only when the client has targets). There is no reaction button. Click again: it closes. |
| 13.3 | Type a client's name in **Search clients** at the top. | The feed shows only that client's meals. |
| 13.4 | As the head coach, pick one coach under **Showing**. | Only that coach's clients' meals. As a coach: only your own clients. |
| 13.5 | Turn a client's Nutrition service off (row menu → Manage coaching services). | Their meals leave the feed. |
| 13.6 | Scroll to the bottom of the feed. | More meals load by themselves until there are no more. |

## 14. Layout, card heights and Needs attention filters (5.6)

| # | Steps | Expected |
|---|---|---|
| 14.1 | In Needs attention, tick **Missed workouts in a row**, then **Training not logged** (More filters). | Only clients with both alerts are listed. Each filter's number in the menu is how many would be listed if you ticked it too. |
| 14.2 | Look at the filter row. | A **Clear filters** button is there. Click it: everyone with an alert is back, the button is gone. Sort, search and Showing are unchanged. |
| 14.3 | With many clients flagged (seed data), look at Needs attention. | The card keeps the same height; the list scrolls inside it and loads more at its bottom. "Show N snoozed clients" stays at the foot of the card. |
| 14.4 | Add 10 tasks; look at Today's to-do. Then mark them all done. | With tasks: a fixed height, scrolling inside. Empty: a small card with "No tasks yet". Same for the Live feed and for "No touchpoint yet this week" (about five rows, then it scrolls and loads more). |
| 14.5 | Window at about 768, 1024, 1280 and 1440 px wide. | Four tiles in one row every time; To-do and Live feed always on the right of Needs attention. On narrow widths the words wrap and the columns are narrower, but nothing moves below. |

## 15. Record your result (S2, S3 meals, 5.6)

| Task | Steps | Result (Pass / Fail) | Date | Notes |
|---|---|---|---|---|
| D09.3 S2 Touchpoint goal | section 12 | | | |
| D09.3 S3 Live feed (meals) | section 13 | | | |
| D09.3 5.6 Layout and filters | section 14 | | | |

## 16. Automated checks for S2, S3 and 5.6

| What | Command (folder) | Expected |
|---|---|---|
| Goal: defaults, head coach change and audit, validation, coach refused, gyms separate | `npx vitest run test/gym-settings.test.ts` (`api/`) | 6 passed |
| Feed: meals and workouts, 7 days, newest first, totals and targets, workout pairing and type filter, roles and Showing, search, services off, cursor paging | `npx vitest run test/dashboard-feed.test.ts` (`api/`) | 13 passed |
| Needs attention with every filter ticked | `npx vitest run test/dashboard-alerts.test.ts` (`api/`) | 13 passed |
| Dashboard screen (to-do, feed, goal, filters, auto-load, scrolling touchpoints card) | `npx vitest run src/features/dashboard` (project folder) | 60 passed |

---

# Manual tests · D09.3 slice S6 ("Program ending soon")

**Make a test case** (seed clients only; paste in the Supabase SQL editor). It gives Meera Iyer the seed's 6-week Standard program, started so it ends in 3 days:

```sql
insert into coach.trainings (gym_id, client_user_id, program_id, start_date, status)
select c.gym_id, c.client_user_id, p.id, current_date - (7 * (select count(*)::int from coach.program_weeks w where w.program_id = p.id) - 1) + 3, 'active'
  from coach.gym_clients c
  join coach_read.client_names n on n.client_user_id = c.client_user_id and n.name = 'Meera Iyer'
  join coach.programs p on p.gym_id = c.gym_id and p.type = 'standard' and p.name ilike '6-week%'
 limit 1;
-- undo afterwards:
-- delete from coach.trainings where id = (select t.id from coach.trainings t join coach_read.client_names n on n.client_user_id = t.client_user_id
--   where n.name = 'Meera Iyer' order by t.created_at desc limit 1);
```

## 17. Program ending soon

| # | Steps | Expected |
|---|---|---|
| 17.1 | As the head coach, open the Dashboard. | At the top of To do: "Meera's program "6-Week Full-Body Hypertrophy" ends in 3 days: assign the next one", with an **Automatic** pill, "Due …" and **Open calendar**. No ⋯ menu on that row. |
| 17.2 | Click **Open calendar**. | Meera's calendar opens. |
| 17.3 | **Showing** → a coach who is not Meera's. | The task is not shown. Back to All coaches: it is. |
| 17.4 | Tick it, **Mark as done**. | It moves to **Done** (still "Automatic"). Reload: it stays in Done. |
| 17.5 | Done → tick it → **Move back to To do**. | It is back in To do. |
| 17.6 | In Programs, assign Meera a next program starting after the end day. | Reload the Dashboard: the task is gone without ticking anything. |
| 17.7 | Run the undo SQL above. | No task for Meera. |

## 18. Automated checks for S6

| What | Command (folder) | Expected |
|---|---|---|
| Rule and API: 7-day window, Live never, next program, roles and Showing, mark done and back, clears when fixed, paging | `npx vitest run test/program-ending.test.ts` (`api/`) | 12 passed |
| To-do card with an automatic task | `npx vitest run src/features/dashboard/todo-card.test.tsx` (project folder) | 11 passed |

## 19. Needs attention: opened row (5.7)

| # | Steps | Expected |
|---|---|---|
| 19.1 | Open the Dashboard and look at a row in Needs attention. | Icons in this order: message, snooze (alarm clock), calendar, ⋯, then the arrow. |
| 19.2 | Hover the message icon (and Tab to it). | "Messaging is coming soon". Clicking it does nothing. |
| 19.3 | Click a client to open the row. | Left: "Last 4 weeks" grid of 28 squares (4 rows of 7, this week last), today outlined, later days dashed, legend under it. Right: This week "X of Y workouts done", Best streak "N days, now M", Training · 30d, Nutrition · 30d. No Touchpoints box; **Open profile** only. |
| 19.4 | Hover a few squares. | Each names its day and "done", "missed", "rest day" or "coming up". Compare with the client's calendar: they match. |
| 19.5 | Click the arrow at the end of the row. | The row closes. |
| 19.6 | Check at 768, 1024, 1280 and 1440 px. | Same layout; the grid and stats wrap under each other only if the card is too narrow. |

| What | Command (folder) | Expected |
|---|---|---|
| Grid and This week rules | `npx vitest run test/recent-weeks.test.ts test/dashboard-alerts.test.ts` (`api/`) | all passed |
| Opened row and message icon | `npx vitest run src/features/dashboard/dashboard.test.tsx` (project folder) | all passed |

# Manual tests · D04.1 to D04.4 (Clients, Coaches, compliance)

Written for the person who signs these tasks off. Nothing is marked **Done** on `docs/FEATURE_BOARD.md` until every step
below that applies to it passes and you tell Claude so (release sign-off is a business decision on recorded evidence).

## 0. Before you start (10 minutes, once)

| Step | What to do |
|---|---|
| 1 | In `api/`: `npm run migrate` (applies migrations up to 0016). |
| 2 | In `api/`: `npm run seed` and `npm run seed:more-clients` for 12+ clients, and `npm run dev:install` for the dev "Simulate accept". |
| 3 | In `api/.env` set `ALLOW_SIMULATED_ACCEPT=true`, then `npm run dev` (the API on port 3100). Keep `NODE_ENV` empty. |
| 4 | In the project folder: `npm run dev`, then open http://localhost:5173 and sign in as the **head coach** (the email at the top of `api/seed/dummy-data.sql`). |
| 5 | Browser at 100% zoom, light mode. Open the browser's developer tools only when a step says so. |
| 6 | Keep this page open and write Pass or Fail beside each step in section 7. |

**What the seed data looks like:** 3 coaches (Neha Kapoor, Arjun Rao, Priya Nair), about 12 clients. Only the first three clients have calendar entries, so only they show training numbers and "Next" dates; the others honestly show "no plan" and a dash. That is correct, not a bug. Real clients will also show every past workout as **due** until the client app can mark workouts done or missed (spec D04.1, "Known gap").

## 1. D04.4 · Clients page

Open **Clients**.

| # | Step | Expected |
|---|---|---|
| 1.1 | Look at the top | Title "Clients", a line like "12 active · 2 invited · 1 archived", buttons Export, Manage tags (greyed), Add client. |
| 1.2 | Look at the four tiles | Clients = your active count. Compliance shows a percentage; the small dropdown switches between "Training + nutrition", "Training" and "Nutrition" and the number changes. Check-ins reviewed shows a dash and "Not tracked yet". Touchpoints shows a percentage and "x of y this week". |
| 1.3 | Look at the cards | Each card: initials with a ring (green = this week's touchpoint goal met), name, "coach · goal", a coloured status pill that also says what it means ("Training overdue · 3 days", "On track", "No training plan"...), a flame with the streak, **Details** and a **⋯** button. |
| 1.4 | Click **Details** on a card | It opens: next due or overdue date, Training and Nutrition percentages with bars and "7d · 90d: x · y", last check-in, tags. Only one card is open at a time. Click **Less** to close. |
| 1.5 | Click a card's name area | You go to that client's page: their name as the heading, the Calendar tab showing their weeks (see the calendar test guide), and an **All clients** link that returns you to the list. (This page belongs to D05.2; only check that it opens and comes back.) |
| 1.6 | Click **List** | A table: Client, Status, Training, Nutrition, Streak, Next, ⋯. Click **Cards** to go back. |
| 1.7 | Open **Sorted by** and choose each option | "Most urgent" puts overdue clients first (oldest overdue first), then due soon, then no plan, then no touchpoint, then the rest. "Name (A to Z)" and "Newest first" reorder as named. |
| 1.8 | Scroll to the bottom of a long list | 9 clients load at a time. The foot says "Showing 9 of 12 · scroll down to load more" with a **Load more** button, then "You've seen all 12 clients". (On a tall screen the next 9 load by themselves: that is expected.) |
| 1.9 | Filters, left panel: **Status** | Active, Invited, Archived each show their clients; the numbers beside them match. |
| 1.10 | Filters: **Coach** (head coach) | Tick Neha: only her clients. Tick two coaches: both. |
| 1.11 | Filters: **Needs** | The four boxes show counts. Tick "Training overdue": only overdue clients, still in urgent order. Tick two: clients with either. **Clear filters** resets. |
| 1.12 | Type in the search box | Narrows by name or tag after a short pause. Press **/** anywhere on the page: the cursor jumps to the search box. A search with no match shows "No clients match" and a button to clear. |
| 1.13 | Stop the API (Ctrl+C in its window), refresh the page | A clear error "We could not load your clients" with **Retry**; start the API again and press Retry: the list returns. |
| 1.14 | Sign in as a plain **coach** (invite one from Coaches if needed) | No Coach filter group, only their own clients, no "Move to another coach" in the ⋯ menu. |

## 2. D04.3 · Add client, invitations, services

| # | Step | Expected |
|---|---|---|
| 2.1 | Click **Add client**, leave everything empty, press the button | Messages under First name, Last name, Email. Nothing is created. |
| 2.2 | Fill first name, last name, email, choose a coach, switch **Client freedom** on and **Nutrition** off, press **Add client** | "Client added". After **Done** the counts go up by one and the client is found by searching their name, under the coach you chose. |
| 2.3 | Add the same email again | A clear message that they are already a client; nothing is created. |
| 2.4 | Choose **Invited** in the Status filter | Invited clients show "Invited · sent N days ago" or "Invite expired", the coach and email, and when it ends. No Details button, no calendar link. |
| 2.5 | ⋯ menu of an invited client | **Resend invite** (shows a new link to copy when a link is set up, otherwise a message), **Cancel invite** (asks first), and in development **Simulate accept**. |
| 2.6 | **Simulate accept** | The client moves from Invited to Active; both counts change. (Only head coach, only in development.) |
| 2.7 | ⋯ menu of a client, **Coaching services** | The five switches as saved. **Save** stays off until you change one; saving shows "Services updated". Open it again: the change is there. Not offered for an archived client. |
| 2.8 | ⋯ menu, **Move to another coach** (head coach) | Pick a coach; the client appears under the new coach. |
| 2.9 | Close any dialog with **Escape** | Focus returns to the button you used to open it. |

## 3. D04.1 · Compliance numbers (check one client by hand)

Use a client who joined at least 8 days ago (a seed client). Run this in the Supabase SQL editor, changing the email:

```sql
-- gives one client the worked example: 3 workouts done, 1 marked missed, 1 left unmarked, and one planned for today
with c as (select u.id from app.users u where u.email = 'client1@seed.fitsphere.test'),
     g as (select gym_id from coach.gym_clients where client_user_id = (select id from c) limit 1)
insert into coach.calendar_activities (gym_id, client_user_id, day, type, status)
select (select gym_id from g), (select id from c), current_date + d.off, 'workout', d.st
from (values (-6,'done'),(-5,'done'),(-4,'missed'),(-3,'planned'),(-2,'done'),(0,'planned')) as d(off, st);
```

| # | Step | Expected |
|---|---|---|
| 3.1 | Open that client's card, **Details** | Training **60%** for 7 days (3 done of 5 counted; today's workout is not counted). |
| 3.2 | Status pill | "Training overdue · 3 days" (the unmarked one, 3 days ago). The Needs filter "Training overdue" includes this client. |
| 3.3 | Change the unmarked one to done (`update coach.calendar_activities set status='done' where ... day = current_date - 3`) and refresh | Training becomes **80%** and the overdue pill goes away. |
| 3.4 | Streak | After 3.3 the streak counts days without a missed or due workout. A missed day resets it; rest days and days with nothing planned count. |
| 3.5 | A client with no calendar entries | "No training plan", dashes where there is nothing to measure, never 0% for "no plan". |
| 3.6 | Remove the test rows afterwards | `delete from coach.calendar_activities where client_user_id = (select id from app.users where email = 'client1@seed.fitsphere.test') and day >= current_date - 6;` |

The numbers follow `docs/adr/CW-ADR-029-compliance-streak-touchpoint-formulas.md` (🟡 Proposed: the owner's approval is still to be recorded) and the "needs" meanings in section 4c of `docs/specs/D04.1-compliance-module.md` (a proposal to confirm).

## 4. D04.2 · Coaches page

Open **Coaches** (head coach only).

| # | Step | Expected |
|---|---|---|
| 4.1 | Look at the list | Active coaches and pending or expired coach invitations. Above the list: **Active n** (selected) and **Deactivated n**. |
| 4.2 | Click **Deactivated** | The coaches who left, each with a "Deactivated" tag and the date they left; no click-through. If nobody was deactivated: "No deactivated coaches". Click **Active** to return. |
| 4.3 | Click a coach with clients | The list folds left, their clients show on the right, 5 at a time with Previous and Next. |
| 4.4 | Same screen, below the clients | If the coach has invited clients: **Invited · n** with each name, email and "Invited · sent n days ago" or "Invite expired". Not counted in "Clients · n". Typing in the search box narrows them too. A coach with none shows no such section. |
| 4.5 | Invite a client for that coach (Clients page, Add client is direct now, so use a seed invitation or an existing invited client), refresh Coaches | The invitation appears under that coach. |
| 4.6 | Deactivate a test coach (⋯ menu) after moving their clients | They disappear from Active and appear under Deactivated. |

## 5. Every screen at four widths

Resize the window (or use the browser's responsive mode) to 768, 1024, 1280 and 1440 px wide, at 100% zoom. Look at **Clients** (cards and list), **Add client**, **Coaches**.

| # | Check | Expected |
|---|---|---|
| 5.1 | Same design at every size | Same parts in the same order: sidebar, title, tiles, **filters beside the clients** (never on top), search and sort bar, clients. Nothing is hidden or rearranged. |
| 5.2 | No sideways scrolling of the page | In the list view a too-wide table scrolls **inside its card**; the page itself never scrolls sideways. |
| 5.3 | Dialogs | Add client and the menus fit on the screen; a tall dialog scrolls inside itself. |

The automated browser tests take screenshots of these sizes: after `npm run test:e2e`, open `test-results/screenshots/` and compare with what you see.

## 6. Keyboard and accessibility (WCAG 2.2 AA)

| # | Check | Expected |
|---|---|---|
| 6.1 | Use the Clients page with the keyboard only (Tab, Shift+Tab, Enter, Space, Escape) | Everything is reachable with a visible focus ring: filters, search, sort, view buttons, cards, Details, ⋯ menu, dialogs. |
| 6.2 | Colour is never the only signal | Every status pill says its meaning in words. |
| 6.3 | Dark mode (Settings, Appearance) | All of section 1 still reads clearly. |
| 6.4 | Zoom to 200% | Nothing overlaps or disappears; content still reachable. |

## 7. Record your result

| Task | Steps that apply | Result (Pass / Fail) | Date | Notes |
|---|---|---|---|---|
| D04.1 Compliance | section 3, 1.2, 1.3 | | | |
| D04.2 Coaches page | section 4, 5, 6 | | | |
| D04.3 Client invites | section 2 | | | |
| D04.4 Clients list | section 1, 5, 6 | | | |

**When a task passes:** tell Claude "D04.x passed the manual test" and Claude changes its row on `docs/FEATURE_BOARD.md` from "Built, awaiting your test" to **Done**. **When a step fails:** write the step number and what you saw (a screenshot helps); Claude fixes it, and the task stays open until the step passes.

## 8. Automated checks you can run yourself

| What | Command (folder) | Expected |
|---|---|---|
| Web component tests | `npm run test` (project) | all pass |
| API tests | `npm test` (`api/`) | all pass |
| Types and lint | `npm run typecheck` and `npm run lint` (project) | no errors |
| Browser tests | `npm run test:e2e` (project) | all pass; then `npx playwright show-report` |

The browser tests use a stand-in for the API, so they prove the screens work in a browser, not the API or the database: that is what the manual test above is for.

# Manual tests · D08.3 (Programs page)

Written for the person who signs this task off. Nothing is marked **Done** on `docs/FEATURE_BOARD.md` until every step below passes and you tell Claude so (release sign-off is a business decision on recorded evidence).

The decision behind this task (`CW-D-36`) is 🟡 Proposed: the owner's approval is still to be recorded. Spec and criteria: `docs/specs/D08-programs.md` (AC-PRG-01 to 22).

## 0. Before you start (5 minutes, once)

Same set-up as `docs/MANUAL_TESTS_D04.md` section 0, plus:

| Step | What to do |
|---|---|
| 1 | No migration is needed for this task (the program tables exist since migration 0004). |
| 2 | Restart the API (`npm run dev` in `api/`), then reload the web app. |
| 3 | Sign in as the **head coach**. Keep a second browser profile signed in as a plain **coach**, and if you can a third as **another coach**, for section 4. |
| 4 | Browser at 100% zoom, light mode. |

## 1. The page and Add program

Open **Programs** in the side menu.

| # | Step | Expected |
|---|---|---|
| 1.1 | Open Programs in a gym with no programs | "No programs yet" with an **Add program** button. The header says "Build once, give to many clients. 0 by {your gym}." |
| 1.2 | **Add program**, press **Create and add workouts** with no name | "Give the program a name." Nothing is created. |
| 1.3 | Name "Hypertrophy Block A", a description, **Standard**, **Intermediate**, create | The program page opens: STANDARD, Intermediate, "1 week · No workouts yet", "0 active clients", the name and description, a "Week 1" tab, and a note that the week builder comes next. |
| 1.4 | ‹ **Programs** | The card is first: STANDARD, "1 WK", "No workouts yet", Intermediate, "No one yet", your initials, **Edit**. The side menu count went up by 1. |
| 1.5 | Add a **Live** program, level **All** | Its card shows LIVE, "DAILY", "Calendar dates", "All levels". |
| 1.6 | A name of 81 characters | The box stops at 80. |

## 2. Search and filters

| # | Step | Expected |
|---|---|---|
| 2.1 | Press **/** on the keyboard | The cursor is in "Search programs". |
| 2.2 | Type part of a name or of a description | Only matching programs show. The All / Standard / Live counts follow the search. |
| 2.3 | **Live** | Only Live programs. The counts stay the same. |
| 2.4 | **All**, then level **Beginner** | Beginner programs and "All levels" programs. |
| 2.5 | Refresh the page | Search, type and level are kept (they are in the address). |
| 2.6 | A search that matches nothing | "No programs match" with **Clear filters**, which brings everything back. |
| 2.7 | **Show FitSphere templates** on | Nothing changes yet: there are no templates until you send the program data. |

## 3. Card menu, settings, duplicate, archive

| # | Step | Expected |
|---|---|---|
| 3.1 | **⋯** on your program | Open, Settings, Duplicate, Archive. |
| 3.2 | **Settings**: turn on "Clients can upload videos", Show past workouts "None", Show upcoming "This week only", **Save** | "Settings saved". Open Settings again: the same values. |
| 3.3 | **Duplicate** | The copy opens, named "Copy of …", owned by you, with no clients. |
| 3.4 | **Archive** | It asks first and says nothing is deleted. Confirm: the card leaves the list and a message with **Undo** shows. |
| 3.5 | **Undo** | The program is back. |
| 3.6 | Open a program, **Edit details** | Name, description and level, but no type. Change the name and save: the page and the card show the new name. |

## 4. Who sees and edits what

| # | Step | Expected |
|---|---|---|
| 4.1 | As the **head coach**, create "Head plan". As **coach A**, create "Coach A plan". As **coach B**, create "Coach B plan" | |
| 4.2 | As **coach A**, open Programs | You see "Coach A plan" (**Edit**) and "Head plan" (**View**). You do **not** see "Coach B plan". The side menu count matches what you see. |
| 4.3 | As coach A, **⋯** on "Head plan" | Open and Duplicate only (no Settings, no Archive). |
| 4.4 | As coach A, open "Head plan" | "View only". No Edit details, Settings or Archive. **Duplicate** works and the copy is yours to edit. |
| 4.5 | As coach A, paste the address of "Coach B plan" (copy it from coach B's browser) | "This program is not available". |
| 4.6 | As the **head coach** | You see all three and can edit, change settings of and archive "Coach A plan". |
| 4.7 | Hand over the head coach role to coach A (Coaches page), then as coach B open Programs | Coach B now sees coach A's programs, and no longer sees the former head coach's. Hand the role back afterwards. |

## 5. States, widths and dark mode

| # | Step | Expected |
|---|---|---|
| 5.1 | Stop the API and reload Programs | "We could not load your programs" with **Retry**. Start the API and press Retry: the list loads. |
| 5.2 | Window at 768, 1024, 1280 and 1440 px wide | The same layout at each: toolbar on one or two lines, cards side by side, no sideways scrolling. |
| 5.3 | Dark mode (Settings, Appearance) | Cards, dialogs and the program page are readable. |
| 5.4 | Keyboard only: Tab through the page, open a card menu with Enter, open and close Add program with Escape | Everything works and the focus is always visible. |

## 6. Program builder (D08.4)

Open a program you created (Programs › a card › Edit).

| # | Step | Expected |
|---|---|---|
| 6.1 | Look under the header | Week tabs (Week 1 …), **+ Week**, "Week 1 options", the note "Days 1–7, not dates…", and seven day columns. |
| 6.2 | **Add** on Day 1 › **Workout**; name it, **+ Exercise**, type "squa", pick one, fill sets and reps, **Save** | The panel closes; Day 1 shows the card with the name, the letter, the exercise and e.g. "3 × 8 @ 60 kg · rest 2:00". |
| 6.3 | **Add** on Day 3 › **Rest day**, with a note | "Rest day" and the note on Day 3. |
| 6.4 | Hover a card (or Tab to it) | Edit, Move, Copy, Delete and a Select box appear. |
| 6.5 | **Edit**, change something, **Save**; then **Edit** and **Cancel** | Saved changes show; Cancel changes nothing. |
| 6.6 | **Move to another day** › Week 1, Day 5 | The card moves to Day 5. Drag a card to another day: it moves too. Reload: it stays. |
| 6.7 | **Copy**, then **Add** on Day 6 › **Paste** | A copy on Day 6. Edit the copy: the original does not change. Before copying, Paste is greyed out. |
| 6.8 | **Delete** a card, then **Undo** in the message | It comes back on the same day with the same exercises. |
| 6.9 | Tick **Select** on two cards › **Delete** | Both go; Undo brings both back. |
| 6.10 | **+ Week**; Week options › **Rename**; **Copy week 1 to…** a new week; then copy week 1 onto week 2 | New week, new name on the tab, an exact copy; copying onto week 2 adds the copies after what was there, nothing removed. |
| 6.11 | Week options › **Delete week** on a middle week | It asks first. Later weeks move up one. With one week left, Delete is greyed out. |
| 6.12 | Back on Programs | The card shows the new length and days a week. |
| 6.13 | Open a **Live** program | Mon–Sun with dates, ‹ › and This week, no week tabs. Add a workout on a date. |
| 6.14 | As a coach, open the head coach's program; open the FitSphere template | Same builder, read-only: no Add, no toolbar, "View only". |
| 6.15 | Show FitSphere templates › **6-Week Full-Body Hypertrophy** | 6 weeks, Mon/Wed/Fri sessions with five exercises, Tue and Sat cardio, Thu and Sun rest days. **Use a copy** gives you an editable version. |

## 7. Assign program and send changes (D09.1)

Needs migration 0019 (`npm run migrate` in `api/`). Use a program with workouts in week 1 and week 2, and two clients of yours.

| # | Step | Expected |
|---|---|---|
| 7.1 | Program page › **Assign program** | Start date, Start from week and day, Find clients, the list with "No program", "On …" or "Has workouts", and Selected · 0. |
| 7.2 | Tick two clients, start next Monday, **Assign to 2 clients** | The dialog closes. **Clients · 2** on the page and "2 active" on the card. Each client's calendar has Day 1 on that Monday, Day 3 on Wednesday, week 2 a week later. |
| 7.3 | Assign to a client who already has planned workouts in that period | "… has workouts after …" with **Replace them** (default) and **Keep both**. Replace removes the planned ones (done ones stay); Keep both keeps them. |
| 7.4 | **Clients · 2** | Each client with "Started …", "week N of M" and a progress bar. |
| 7.5 | **Remove** a client, confirm | They leave the list. Their past workouts stay; future ones from this program are gone. |
| 7.6 | Change a workout in the builder | The bar shows "Changes not sent to N clients" and **Publish changes**. Clients' calendars have not changed yet. |
| 7.7 | On one client's calendar (calendar API or screen), change that day by hand; then **Publish changes** | Other clients' future days show the change; the hand-changed day and any done day stay as they were. The notice goes away. |
| 7.8 | Delete a day in the builder, move another, **Publish changes** | The deleted day disappears from clients' future calendars; the moved one moves. |
| 7.9 | Turn **Send my changes to assigned clients** off | "Off: clients keep the workouts they were given." No Publish changes. |
| 7.10 | As a coach, open Assign | Only your own clients; no Coach filter. |
| 7.11 | A FitSphere template; an archived program | No Assign on the template; Assign greyed out on the archived program. |

## Result

| Section | Pass / Fail | Notes |
|---|---|---|
| 1 | | |
| 2 | | |
| 3 | | |
| 4 | | |
| 5 | | |
| 6 | | |
| 7 | | |

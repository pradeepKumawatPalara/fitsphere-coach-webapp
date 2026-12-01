# Manual tests · D05.1 and D05.2 (tags, export, archive, client page, private notes)

Written for the person who signs these tasks off. Nothing is marked **Done** on `docs/FEATURE_BOARD.md` until every step below that applies passes and you tell Claude so (release sign-off is a business decision on recorded evidence).

The decisions behind these tasks (`CW-D-34`, `CW-D-35`) are 🟡 Proposed: the owner's approval is still to be recorded.

## 0. Before you start (10 minutes, once)

Same set-up as `docs/MANUAL_TESTS_D04.md` section 0, plus:

| Step | What to do |
|---|---|
| 1 | In `api/`: `npm run migrate` (applies migration 0017, the notes table). |
| 2 | Restart the API (`npm run dev` in `api/`), then reload the web app. |
| 3 | Sign in as the **head coach**. Keep a second browser profile signed in as a plain **coach** (invite one from Coaches if needed) for steps 1.8, 2.8 and 4.6. |
| 4 | Browser at 100% zoom, light mode. |

## 1. D05.1 · Tags

Open **Clients**.

| # | Step | Expected |
|---|---|---|
| 1.1 | Click **Manage tags** (top right) | A pop-up with the gym's tags, each with "n clients", and a "New tag" box. |
| 1.2 | Type a name, press **Add tag** | The tag appears in the list with "0 clients". |
| 1.3 | Add the same name again, in other capitals | "A tag with that name already exists." Nothing is added. |
| 1.4 | **Rename** a tag | The new name shows here and on every client that has it (check the filter panel on the left). |
| 1.5 | **Delete** a tag that clients have | It asks first and says "It will be removed from n clients". **Keep it** cancels. Deleting removes it from those clients. |
| 1.6 | On a client's **⋯** menu choose **Edit tags** | The tags the client has are ticked. Tick another, press **Save**: the client card shows it. |
| 1.7 | In Edit tags, type a new tag and press **Add tag** | It is created and ticked at once. |
| 1.8 | As a plain coach, open **Manage tags** | You can add a tag. There is no Rename or Delete, and the text says only the head coach can. |
| 1.9 | Tag filter in the left panel | Ticking a tag shows only its clients. |

## 2. D05.1 · Archive and restore

| # | Step | Expected |
|---|---|---|
| 2.1 | **⋯** on a client, **Archive client** | It asks first and says nothing is deleted. **Keep active** cancels. |
| 2.2 | Confirm | The client leaves the Active list. The counts under the title change (active down, archived up). |
| 2.3 | Choose **Archived** in the Status filter | The client is there. Their **⋯** menu shows **Restore client** and no Archive. |
| 2.4 | **Restore client**, confirm | The client is back under Active, with the same coach. |
| 2.5 | Archive a client, then deactivate their coach (Coaches page), then restore the client as head coach | The pop-up says the previous coach has left and asks you to choose a coach. Restore stays off until you do. |
| 2.6 | Same as 2.5 as a plain coach (coach whose client you archived) | "Their coach has left. Ask the head coach to restore them." |
| 2.7 | Open an archived client's page, **Profile and settings** | **Restore client** is offered; services say "Restore this client to change their services." |
| 2.8 | As a plain coach, open another coach's client by its address | "We could not find this client" (never a hint that it exists). |

## 3. D05.1 · Export

| # | Step | Expected |
|---|---|---|
| 3.1 | Click **Export** | A pop-up titled **Export CSV**: which clients (on screen / all that match the filters) and the columns in two lists, all ticked. Client Email, Phone Number, Birthday, Height, Weight, Sex, Address, Location and the others without data are greyed out and say why. |
| 3.2 | Click **Deselect all** | **Export** turns off (at least one column is needed). **Select all** ticks every available column again. |
| 3.3 | Keep every column ticked, **Clients on screen**, **Export** | A `clients.csv` downloads. Open it in Excel or Sheets: the columns are the ones you ticked, one row per client on screen, accents read correctly. |
| 3.4 | Choose **All clients that match the filters**, **Export** | The file has every client of that view (more than 9 if you have them), not only the loaded ones. Search or filter first and the file follows the filter. |
| 3.5 | Give a test client the name `=1+1` (or a goal starting with `=`), export | The cell shows the text `=1+1`, it does not calculate. |
| 3.6 | Export five times in a minute with "all" | The sixth says to wait a moment. |
| 3.7 | In the database: `select action, after, at from coach.audit_log where action = 'client.export' order by id desc limit 5;` | One row per export: scope (`page` or `all`), row count, column names. No client names or values. |
| 3.8 | As a plain coach, export all | The file holds only your own clients. |

## 4. D05.2 · The client page

From **Clients**, click a client's name, or **⋯ → Edit profile**.

| # | Step | Expected |
|---|---|---|
| 4.1 | Look at the top | A black header: **All clients** link, initials, the client's name, "coach · goal · client since 2 Mar 2026", a streak pill, the status pill (with words), the tags. No Message button. |
| 4.2 | Look at the tabs | Calendar, Progress, Targets, Food log, Check-ins and notes, Goals, Training days, Equipment, Files, Profile and settings. The current one is underlined. |
| 4.3 | Click Calendar, Progress, Targets, Food log, Goals, Training days, Equipment, Files | Each says "<name> is coming soon". The address changes and the tab stays selected. |
| 4.4 | Open **Profile and settings** | Cards: Coaching (coach, goal, status), Tags, Coaching services (the five switches), Archive client. No phone, birth date or health detail. |
| 4.5 | Change a switch | **Save** turns on; **Discard** puts it back. Save shows "Services updated"; reload: the change is kept. |
| 4.6 | **Edit tags** here | Same as step 1.6. |
| 4.7 | **Archive client** here | Same as 2.1 and 2.2; the page then shows Restore. |
| 4.8 | Open `/clients/<some other id>` | "We could not find this client" with a way back. |
| 4.9 | Stop the API and reload | "We could not load this client" with **Retry**; start the API, press Retry, the page returns. |

## 5. D05.2 · Private notes

Open **Check-ins and notes**.

| # | Step | Expected |
|---|---|---|
| 5.1 | Look at the page | A "Private notes" card (it says the client never sees them) and a "Check-ins" card that says Coming soon. |
| 5.2 | Type a note, press **Add note** | It appears at the top, "You · today's date". The box empties. |
| 5.3 | Tick **Pin this note** and add another | It shows "Pinned" and stays above newer notes. |
| 5.4 | **Pin** and **Unpin** a note | Pinned notes sort first, then newest first. |
| 5.5 | **Edit** your own note | The text changes and it says "edited <date>". There is no Edit on another coach's note. |
| 5.6 | **Delete** a note | It asks first. Keep it cancels. As head coach you can delete any note; as a plain coach only your own. |
| 5.7 | Write more than 2,000 characters | The box stops at 2,000 and shows the count. |
| 5.8 | An archived client's notes tab | The notes are readable, adding is replaced by "This client is archived", Pin, Edit, Delete are off. |
| 5.9 | In the FitSphere client app, look for these notes | They are nowhere (notes are only in the coach app). |
| 5.10 | In the database: `select action, after from coach.audit_log where action like 'client.note.%' order by id desc limit 5;` | Actions only (add, edit, pin, remove), never the text. |

## 6. Every screen at four widths, and the keyboard

Resize to 768, 1024, 1280 and 1440 px wide at 100% zoom. Look at **Clients** (with each new pop-up open), the **client page** and its **Profile and settings** and **Check-ins and notes** tabs.

| # | Check | Expected |
|---|---|---|
| 6.1 | Same design at every size | Same parts in the same order; the header, tabs and cards only get wider or narrower. |
| 6.2 | No sideways scrolling of the page | The tab row wraps onto a second line instead of scrolling. |
| 6.3 | Keyboard only (Tab, Shift+Tab, Enter, Space, Escape) | Every button, tab, checkbox, switch and pop-up works with a visible focus ring. Escape closes a pop-up and the focus returns to the button you used. |
| 6.4 | Dark mode (Settings, Appearance) | The black header, cards and pop-ups still read clearly. |
| 6.5 | Zoom to 200% | Nothing overlaps; the pop-ups scroll inside themselves. |

## 7. Record your result

| Task | Steps that apply | Result (Pass / Fail) | Date | Notes |
|---|---|---|---|---|
| D05.1 Tags, export, archive | sections 1, 2, 3, 6 | | | |
| D05.2 Client page, notes | sections 4, 5, 6 | | | |

**When a task passes:** tell Claude "D05.x passed the manual test" and Claude changes its row on `docs/FEATURE_BOARD.md` from "Built, awaiting your test" to **Done**. **When a step fails:** write the step number and what you saw (a screenshot helps); Claude fixes it, and the task stays open until the step passes.

## 8. Automated checks you can run yourself

| What | Command (folder) | Expected |
|---|---|---|
| API tests | `npx vitest run --config vitest.config.ts --root .` (`api/`) | all pass |
| Web tests | `npm run test` (project) | all pass |
| Types and lint | `npm run typecheck` and `npm run lint` (project) | no errors |

Note: in `api/`, plain `npm test` can pick up the web app's test settings on this machine and fail with "failed to find the current suite". The command above names the API's own settings and works.

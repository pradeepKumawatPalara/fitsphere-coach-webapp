# Spec · What is built so far (D01 to D05.2), as of 1 Dec 2026

| | |
|---|---|
| **Status** | 🟡 Draft. Describes the code in the repo, not a plan. Written from the files, `docs/FEATURE_BOARD.md` and the ADRs. Every decision it relies on (CW-D-23 to CW-D-35) is still 🟡 Proposed, so none of this is signed off. |
| **Purpose** | One place that says what a coach, a head coach and the API can do today, how it is built, and what is not done. It does not replace the detailed specs: [D04.1](D04.1-compliance-module.md) (compliance numbers) and [D04.3](D04.3-client-invites.md) (client invites). |
| **Not claimed** | "Done". The owner marks a task Done in the sheet after the manual tests (`docs/MANUAL_TESTS_D04.md`, `docs/MANUAL_TESTS_D05.md`). Nothing here has that sign-off. |
| **Rules** | CLAUDE.md rules 1 to 10 (API only, gym scoping, roles, no email sent); REQ-009 to REQ-014 of `docs/STANDARD_IT_TESTING_RULES.md` |
| **Risk tier** | High (personal data, cloud tokens) |

## 1. Scope at a glance

| Area | Task | State |
|---|---|---|
| Repo, tooling, env files | D01 | Built (Vite + React + the API in `api/`; no CI workflow in the repo) |
| Database schema `coach`, RLS, seeds | D02.1, D02.2 | Built: migrations 0001 to 0017 |
| Design tokens, shell, notifications panel | D02.3, D02.4 | Built, in progress in the sheet |
| Auth, team, settings, coach invites | D03.1 to D03.5 | Built |
| Compliance numbers and client summary | D04.1 | Built; Playwright test and owner approval of formulas missing |
| Coaches page | D04.2 | Built, awaiting owner test |
| Client invites and Add client | D04.3 | Built, awaiting owner test |
| Clients list | D04.4 | Partly built; manual test at 4 widths pending |
| Tags, archive, export | D05.1 | Built, awaiting owner test |
| Client page, private notes | D05.2 | Built, awaiting owner test |
| Exercise library, workouts, calendar, programs, dashboard "Needs attention", chat | D05.3 onward | **Not started** (menu routes show placeholders) |

## 2. Users and access

- **Head coach** (gym owner): whole gym, manages coaches, tags, moves clients. **Coach**: own clients only. Roles are CW-D-20, still Proposed.
- Every call needs a signed-in member; the gym id comes from the membership, never from the request. Role checks are in the API; the web hides what a role cannot use.
- Route access levels: `public` (health, invitation preview), `account` (signed in, no gym needed), `member` (in a gym), `head_coach` only.

## 3. Features

### 3.1 Sign-in and account (D03.1 to D03.4)
- Sign up (18+ and terms), email confirmation, log in, forgot and reset password, log out, with all error states. Auth is Supabase Auth (CW-D-22).
- `GET /v1/coach/me` returns the account and membership. `POST /v1/coach/account`, `POST /v1/coach/team` (name your team: the user becomes head coach), `GET /v1/coach/team`.
- Settings page: name, photo (upload link then upload), theme, units, time zone, password change. `GET` and `PATCH /v1/coach/settings`, `POST /v1/coach/settings/photo-upload`.
- **Parked:** photo upload needs R2 CORS, which the team cannot reach yet.

### 3.2 Coach invitations (D03.5)
- Head coach adds a coach: 7-day expiry, 20 a day, resend, cancel. `POST` and `GET /v1/coach/invitations`, `…/:id/resend`, `…/:id/cancel`, `GET …/mine`.
- **No email is sent** (rule 10). The API returns the link and the head coach copies it. The notice with a Copy button is `invite-link-notice.tsx`.
- Public `GET /v1/coach/invitations/preview?token=` (CW-D-31) returns gym name, invited name, email and role for a pending invitation only. The invitation link opens sign-up with the email locked and no role choice. `POST …/accept` is the real check: the email must match.

### 3.3 Shell and notifications (D02.4)
- Sidebar with tabs and counts, Library group, notifications bell panel, profile menu, dark and light theme, routes for Dashboard, Clients, Programs, Coaches, Library, Settings.
- `GET /v1/coach/summary` (counts), `GET /v1/coach/notifications`, `POST …/notifications/read-all`.
- Dashboard, Programs and the three Library pages are placeholders.

### 3.4 Coaches page (D04.2)
- Stats, list with split view of a coach's clients. Row menu: deactivate (with client reassignment), make head coach, move a client, assign clients, resend or cancel a coach invite.
- Active / Deactivated filter (deactivated is read-only, shows the leave date). Each coach's invited clients are listed under their clients.
- API: `GET /v1/coach/coaches`, `…/:userId/clients`, `…/:userId/assignable-clients`, `…/:userId/invited-clients`, `POST …/:userId/clients`, `POST …/:userId/deactivate`, `POST …/:userId/make-head`, `POST /v1/coach/clients/:userId/move`. All head coach only.
- The Active / Deactivated filter and invited-clients list are not on the canvas board (to add there). Coaches page follows board "03 Coaches | 2".

### 3.5 Clients list (D04.4)
- Server-side list, 9 per page with load more on scroll; cards (minimal and Details), list view, tiles, filter panel (search, status, coach, tags, Needs filters with counts), sort control, Invited and Archived views, counts in the header.
- Compliance on cards, rows and tiles (training %, nutrition %, streak, touchpoints, next due).
- API: `GET /v1/coach/clients` (paged, filtered, sorted), `…/counts`, `…/overview`, `GET /v1/coach/tags`.
- Loading (skeleton), empty and error states on every view.

### 3.6 Adding a client (D04.3)
- **Add client dialog:** first and last name, email, coach (head coach only), five service switches (Training, Nutrition, Weekly check-ins, Touchpoints on; Client freedom off), optional details.
- **Adds the client as active at once** (CW-D-33): `POST /v1/coach/clients`. No invitation, link or email. One active client per email per gym; the same email in another gym is allowed. A person who already has a FitSphere account cannot be added this way (open point).
- **Works only in development.** In production the call answers `ADD_CLIENT_UNAVAILABLE` until the client repo supplies the function that creates a pending user (CW-ADR-033 point 2). A development stand-in (`coach_dev.create_pending_client`, installed by `npm run dev:install`, never a migration) plays it and takes any email.
- **Client invitations still exist** (CW-D-30) for people with an account and for invitations already sent: `POST /v1/coach/client-invitations`, `…/:id/resend`, `…/:id/cancel`, and a dev-only `…/:id/simulate-accept` that is not registered unless `ALLOW_SIMULATED_ACCEPT=true`. The API refuses to start with that setting on in production. Real acceptance by the client app is undecided (C-D7).
- **Coaching services dialog:** `GET` and `PATCH /v1/coach/clients/:id/services`, assigned coach or head coach, audit row on change.

### 3.7 Tags, archive, export (D05.1)
- **Tags** belong to the gym. Names 1 to 40 characters, unique ignoring case. Any member creates a tag and sets a client's tags; only the head coach renames or deletes (deleting removes it from every client). `POST`, `PATCH`, `DELETE /v1/coach/tags[/:id]`, `PATCH /v1/coach/clients/:id/tags`.
- **Archive and restore:** head coach any client, coach their own. Nothing deleted, the client app is not told. Restore goes to the previous coach; if that coach has left, the head coach chooses one. `POST /v1/coach/clients/:id/archive` and `…/restore`.
- **CSV export:** coach picks columns from a fixed list. Current page is built in the browser, "export all" by `GET /v1/coach/clients/export` (limited to 5 a minute per address). Every export writes an audit row with who, when, scope, row count and columns, but no names or values (`POST …/export-audit`).
- **Not built:** exporting only selected rows (the list has no row selection).

### 3.8 Client page and private notes (D05.2)
- Black header (name, coach, goal, start date, streak, status) and ten tabs. `GET /v1/coach/clients/:id`.
- **Live tabs (2 of 10):** Profile and settings (coach, start, goal, services, tags, Archive or Restore) and Check-ins and notes (private notes only; check-ins say Coming soon).
- **Coming soon:** Calendar, Progress, Targets, Food log, Goals, Training days, Equipment, Files.
- `GET /v1/coach/clients/:id/summary` (compliance numbers) is built and tested in the API; I did not confirm that the client page shows it. Check before relying on it.
- **Private notes:** 1 to 2000 characters, pin, edit own, delete own (head coach deletes any). Seen only by the assigned coach and head coach; never by the client. `GET`, `POST /v1/coach/clients/:id/notes`, `PATCH`, `DELETE …/notes/:noteId`.
- Client-owned details (birth date, phone, health) are not shown (CW-ADR-028).

### 3.9 Compliance module (D04.1)
- Pure module `api/src/compliance/`: training % and nutrition % over 7, 30 and 90 days, streak (rest days count), touchpoints this week, next due. Formulas are in CW-ADR-029 (Proposed) and are not repeated here. "Not logged" is `null`, never 0.
- Needs-attention definitions used by the list filters are a proposal (D04.1 section 4c).

## 4. Data

- Schema `coach`, plain-SQL migrations 0001 to 0017, RLS under a restricted role, gym scoping by `gym_id` (CW-D-25). The coach API never writes the client app's `app` schema (CW-D-28).
- Later migrations: 0012 client invites, 0013 accept function, 0014 invitation details, 0015 add client directly, 0016 deactivated members, 0017 client notes.
- Dev only, never migrations: `api/dev/` (simulated accept, pending client), `api/seed/` sample data.

## 5. Cross-cutting rules that are built in

- **No email** is sent; links are handed back (rule 10). `RESEND_API_KEY` and `EMAIL_FROM` stay empty.
- **No personal data in logs or error messages** (names, emails, DOB, phone, health).
- Rate limits: 20 invitations a day per person, 30 a minute on sensitive writes, 5 a minute for export all, 30 a minute on the public preview.
- Audit rows for: service change, archive, restore, move, export, add client.
- The web app calls only the Node API; server state in TanStack Query; every screen has loading, empty and error states; same layout at every desktop and tablet width, `rem` sizes (root 14px).

## 6. Acceptance criteria that exist today

| Area | IDs | Where |
|---|---|---|
| Compliance | AC-CMP-01 to 23 | D04.1, `api/test/compliance.test.ts`, `client-summary.test.ts` |
| Client invites | AC-CIV-01 to 14 | D04.3, `api/test/client-invitations*.test.ts`, `client-services.test.ts` |
| Other areas | **none written yet** | see section 8 |

## 7. Tests that exist

- API (Vitest, real database): `api/test/` has 25 files covering config, invitations, settings, coaches, clients, compliance, client invites, add client, tags, archive, export, notes, seed and migrations.
- Web (Vitest, React Testing Library, MSW): next to the code, for auth pages, shell, settings, accept invite, coaches, clients (container, cards, list, filters, load more, add client, services, D05 dialogs, page, routes), CSV export, UI gallery with axe.
- Playwright (`e2e/`: login, clients, coaches, responsive) runs against a stand-in API, not the real one.
- Run `npm run typecheck`, `npm run lint`, `npm run test` before calling anything done; I have not run them for this document.

## 8. Gaps and open points (what a reader should not assume)

1. **Add client is development-only** until the client repo supplies the pending-user function (CW-D-33).
2. **Real client acceptance** of an invitation is undecided (C-D7).
3. **All decisions CW-D-23 to CW-D-35 are Proposed**, including roles (CW-D-20) and the compliance formulas. Nothing here is approved for release.
4. **Acceptance criteria are missing** for sign-in, settings, coach invites, coaches page, clients list, tags, archive, export and the client page (REQ-009 asks for them before code). Proposed next step: write AC-AUTH, AC-COA, AC-CLI and AC-D05 sets from the manual test sheets.
5. **Manual tests not yet run by the owner:** D04.1 to D04.4, D05.1, D05.2, plus the 768, 1024, 1280 and 1440 px check.
6. **No CI workflow** in the repo and no `db:check` script, although D01.4 and D01.5 are Done in the sheet.
7. **Photo upload** is parked (R2 CORS).
8. **Export of selected rows**, the Playwright test for compliance, and the Message and Assign program buttons are not built.
9. **Not on a canvas board, to compare:** Manage tags, Edit tags, Export, Archive and Restore dialogs, and the Coaches page Active / Deactivated filter.
10. **Modified files are not committed.** Most of this work is uncommitted in the working tree (the git status shows many modified and untracked files).

## 9. Source map

| Need | File |
|---|---|
| Day-by-day status | `docs/FEATURE_BOARD.md` |
| Decisions | `docs/DECISIONS.md`, `docs/adr/CW-ADR-0xx-*.md` |
| Data | `docs/data-model.md`, `api/migrations/` |
| Manual tests | `docs/MANUAL_TESTS_D04.md`, `docs/MANUAL_TESTS_D05.md` |
| API routes | `api/src/routes/` |
| Web features | `src/features/<area>/`, `src/routes/` |

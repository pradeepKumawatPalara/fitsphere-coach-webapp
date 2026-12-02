# Spec · D04 Coaches and clients

| | |
|---|---|
| **Status** | 🟡 Draft, as built. D04.1 and D04.4 In progress; D04.2 and D04.3 built, awaiting owner test. |
| **Decisions** | CW-ADR-029 (compliance formulas), 030 (client invitations), 032 (client details), 033 (add client directly), CW-ADR-011 (server-side tables), 012 (CSV). All Proposed. |
| **Detailed specs** | [D04.1](../D04.1-compliance-module.md), [D04.3](../D04.3-client-invites.md) |
| **Manual tests** | `docs/MANUAL_TESTS_D04.md` |
| **Risk tier** | High |

## D04.1 Compliance module
- Pure module `api/src/compliance/`: training % and nutrition % (7, 30, 90 days), streak (rest days count), touchpoints this week, next due. Not logged is `null`, never 0.
- `GET /v1/coach/clients/:id/summary`. On the list: `GET /v1/coach/clients/overview`, the `needs` filter.
- AC-CMP-01 to 23. Tests: `compliance.test.ts` (38), `client-summary.test.ts` (12), `client-list-compliance.test.ts`.
- Missing: Playwright test; owner approval of formulas; Needs definitions are a proposal.

## D04.2 Coaches page
- Stats, list, split view of a coach's clients. Menu: deactivate with reassignment, make head coach, move client, assign clients, resend or cancel coach invite.
- Active / Deactivated filter (deactivated read-only with leave date); invited clients under each coach.
- Head coach only: `GET /v1/coach/coaches`, `…/:userId/clients`, `…/assignable-clients`, `…/invited-clients`, `POST …/:userId/clients`, `…/deactivate`, `…/make-head`, `POST /v1/coach/clients/:userId/move`. Migrations 0011, 0016.
- The filter and invited list are not on the canvas board.

**Acceptance criteria (D04.2, written 2 Dec 2026 from what is built; 🟡 Proposed until the owner confirms them)**

| ID | Criterion | Test |
|---|---|---|
| AC-COA-01 | **Given** the head coach, **when** they open Coaches, **then** the active team is listed with roles and client counts; a plain coach is refused (403). | `coaches-page.test.tsx`, `api/test/coaches.test.ts` |
| AC-COA-02 | **When** they invite a coach with a valid name and email, **then** a pending invitation shows as an Invited row, and the link is handed over to copy when no email service is set. | `coaches-page.test.tsx`, `e2e/coaches.spec.ts` |
| AC-COA-03 | **When** they click a coach, **then** the list folds left and that coach's clients show on the right, 5 at a time, searchable, with the coach's invited clients below. | `coach-clients.test.tsx`, `e2e/coaches.spec.ts` |
| AC-COA-04 | **When** they move a client, **then** the client changes coach and the old coach loses access at once. | `coach-clients.test.tsx`, `api/test/coaches.test.ts`, `e2e/coaches.spec.ts` |
| AC-COA-05 | **Given** a coach with clients, **then** Deactivate stays disabled until every client has a new coach (all to one, or one by one); the coach then moves to the Deactivated filter. | `coach-clients.test.tsx`, `e2e/coaches.spec.ts` |
| AC-COA-06 | **When** they make another coach head coach, **then** their password is checked first, and they lose the head-coach pages. | `coach-clients.test.tsx`, `api/test/coaches.test.ts` |
| AC-COA-07 | **Then** the Deactivated filter shows coaches read-only with the day they left, and nothing to open. | `e2e/coaches.spec.ts`, `api/test/coaches-deactivated.test.ts` |
| AC-COA-08 | **Then** the page has loading, empty and error states, and no accessibility violations. | `coaches-page.test.tsx`, `e2e/coaches.spec.ts` |
| AC-COA-09 | **Then** per-coach compliance, needs-attention and check-in numbers show a dash until CQ-30 is decided. | `coaches-page.test.tsx` |

## D04.3 Add client and invites
- **Add client** (`POST /v1/coach/clients`, CW-D-33): active at once, no invitation or email, five service switches (Training, Nutrition, Weekly check-ins, Touchpoints on; Client freedom off), optional details. One active client per email per gym.
- **Development only.** In production it returns `ADD_CLIENT_UNAVAILABLE` until the client repo supplies a pending-user function. Dev stand-in `coach_dev.create_pending_client` (never a migration).
- **Client invitations** stay for people with an account: create, resend, cancel, and dev-only `simulate-accept` (absent unless `ALLOW_SIMULATED_ACCEPT=true`; API refuses to start with it in production). How a real client accepts is undecided (C-D7).
- **Coaching services:** `GET` and `PATCH /v1/coach/clients/:id/services`, audit row on change.
- AC-CIV-01 to 14. Migrations 0012 to 0015.

## D04.4 Clients list
- Server-side, 9 per page, load more on scroll. Cards (minimal and Details), list view, tiles, filters (search, status, coach, tags, Needs), sort, Invited and Archived views, counts.
- `GET /v1/coach/clients`, `…/counts`, `…/overview`, `GET /v1/coach/tags`. Loading, empty and error states.
- Pending: owner manual test at 768, 1024, 1280, 1440 px.

## Gaps
- No acceptance criteria for D04.4 (D04.2 now has AC-COA-01 to 09).
- Per-coach compliance numbers wait for CQ-30.
- Add client does not work in production.

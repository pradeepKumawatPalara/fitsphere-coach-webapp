# CW-ADR-034 · Client tags, archive and restore, CSV export audit

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-34 in `docs/DECISIONS.md` |
| **Date** | 30 Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D05.1: managing tags, putting tags on clients, archiving and restoring a client, the CSV export with a column picker and its audit row. |
| **Risk tier** | High (the export carries clients' personal data out of the system; archiving removes a coach's access) |

## Context

The tables already exist (`coach.client_tags`, `coach.client_tag_links`, `coach.gym_clients.status`, `coach.client_links.end_reason = 'archived'`). Nothing in the owner's documents says who may manage tags, what archiving does to a client's coach link, or what an export audit row holds. CW-D-12 (Accepted) already fixes the export split: the browser exports selected rows or the current page, the API exports everything.

## Options considered

Security and privacy are pass/fail first.

| Criterion (weight) | A. Gym-wide tags, any coach tags own clients, head coach renames and deletes (proposed) | B. Tags per coach | C. Only the head coach touches tags |
|---|---|---|---|
| Privacy | Pass | Pass | Pass |
| Security (20%) | 4 | 4 | 5 |
| Maintainability (20%) | 5 | 3 | 5 |
| Reliability (15%) | 4 | 3 | 4 |
| Performance (15%) | 5 | 5 | 5 |
| Scalability (10%) | 4 | 4 | 4 |
| Cost (10%) | 5 | 3 | 5 |
| Integration (10%) | 5 (the list filter and the `tags` table are already gym-wide) | 2 | 4 |
| **Weighted** | **4.6** | **3.4** | **4.6** |

A and C tie. A is proposed because a coach who cannot tag their own clients would have to ask the head coach for every tag. Scores are a proposal for the owner to review.

## Decision

1. **Tags belong to the gym.** Names are 1 to 40 characters, unique ignoring case. Any member creates a tag and puts it on, or takes it off, a client they can see. Only the head coach renames or deletes a tag (deleting removes it from every client).
2. **Archiving** (head coach any active client, coach their own): the client becomes `archived`, the active coach link ends with reason `archived`, an audit entry is written. Nothing is deleted, and the client app is not told. **Restoring** (head coach, or the coach the client had) returns the client to `active` with a new link to the previous coach. If that coach has left, the head coach must choose one (`coachUserId`); a coach cannot restore into someone else's name.
3. **Export.** Selected rows and the current page are built in the browser; "export all" is built by the API (`GET /v1/coach/clients/export`), for the view and filters the person has chosen, never more than the person may see. Columns are chosen by the coach from a fixed list: client ID, client name, coach, coach email, status, start date, archive date, timezone, referred by, highest streak, tags, goal, streak, training % and nutrition % (the 30-day figures shown on the client card). The dialog follows the owner's Export CSV design (30 Nov 2026) and also lists the client's email, phone, birthday, sex, height, weight, address and location, emergency contact, T-shirt size, workouts completed, lifestyle Rx's completed and last consultation, **switched off**: the client's profile is private until Q-059 is decided (these export nothing, not blanks), and the others are not stored or defined yet. **No client email, phone, date of birth or health detail is exported.** Turning those columns on needs Q-059 decided and a new Proposed ADR. Cells that start with `=`, `+`, `-` or `@` are written with a leading apostrophe so a spreadsheet does not run them as a formula.
4. **Every export writes an audit row**, for a browser export too (`POST /v1/coach/clients/export-audit`): who, when, the scope (selected, page or all), how many rows and which columns. It holds no names and no values. "Export all" is limited to 5 a minute per network address (the API's general limit is per address too).
5. Archived and invited clients are listed by the existing status filter (D04.4); no new view is needed.

## Why

It uses the tables as they are, keeps each coach's reach to their own clients, and leaves a trace of every file that carries personal data out of the system.

## Rejected

Tags per coach (the filter and search are gym-wide); deleting a client instead of archiving; exporting contact details (not needed by the coach, and a leak risk).

## Consequences

- A coach cannot undo another coach's tag, only the head coach can.
- Restoring a client whose coach left needs the head coach.
- The audit log grows by one row per export, per archive and per restore.

## Related decisions

CW-D-12 (CSV export, Accepted), CW-D-25 and CW-D-28 (tenancy, own client link), CW-D-29 (streak and compliance in the export), CW-D-30 open point (re-inviting an archived client's email).

## Open points

1. Whether a coach should be allowed to rename or delete a tag only they use.
2. Whether the export should offer contact details to the head coach.
3. Whether an archived client's email may be invited again, or must be restored (CW-ADR-030).

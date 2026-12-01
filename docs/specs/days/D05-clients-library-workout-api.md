# Spec · D05 Clients, library, workout API

| | |
|---|---|
| **Status** | 🟡 Draft, as built on 1 Dec 2026. D05.1 and D05.2 built, awaiting owner test. D05.3 and D05.4 not started. |
| **Decisions** | CW-ADR-034 (tags, archive, export), CW-ADR-035 (client page and private notes), CW-ADR-026 (exercise history search), CW-ADR-009, 011. Proposed. |
| **Manual tests** | `docs/MANUAL_TESTS_D05.md` |
| **Risk tier** | High |

## D05.1 Tags, archive, export (built)
- **Tags** are gym-wide, 1 to 40 characters, unique ignoring case. Any member creates and sets a client's tags; only the head coach renames or deletes. `POST /v1/coach/tags`, `PATCH` and `DELETE …/tags/:id`, `PATCH /v1/coach/clients/:id/tags`.
- **Archive and restore:** head coach any client, coach their own; nothing deleted; client app not told; restore returns to the previous coach, or the head coach picks one if they left. `POST …/clients/:id/archive` and `…/restore`.- **CSV export:** column picker from a fixed list; current page in the browser; export all by `GET /v1/coach/clients/export` (5 a minute); audit row for every export, with no names or values (`POST …/export-audit`).
- Web: manage tags, edit tags, export, archive and restore dialogs. Not on a canvas board.
- **Not built:** export of selected rows (the list has no row selection).

## D05.2 Client page and private notes (built)
- Black header (name, coach, goal, start, streak, status) and ten tabs. `GET /v1/coach/clients/:id`. Board: `ClientCalendar2` (light).
- Live: **Profile and settings** (coach, start, goal, services, tags, archive or restore) and **Check-ins and notes** (private notes; check-ins say Coming soon).
- Coming soon: Calendar, Progress, Targets, Food log, Goals, Training days, Equipment, Files. No Message or Assign program button.
- **Private notes** (`coach.client_notes`, migration 0017): 1 to 2000 characters, pin, edit own, delete own (head coach any). Seen only by the assigned coach and head coach, never the client. `GET` and `POST …/clients/:id/notes`, `PATCH` and `DELETE …/notes/:noteId`.
- Client-owned details (birth date, phone, health) are not shown.
- Whether the client page shows the compliance summary is unconfirmed.

## D05.3 Exercise library (not started)
Search API (pattern, equipment, name, close match), custom exercises, Library page, exercise picker. Depends on D02.2. The library tables exist (migration 0003).

## D05.4 Workout schema and calendar entries API (not started)
Blocks, letters, supersets, prescription; create, update, delete, move, copy, rest day. Depends on D05.3.

## Gaps
- No acceptance criteria for D05.1 and D05.2.
- D05.1 and D05.2 were built on request before the owner's test of D04.

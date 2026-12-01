# CW-ADR-035 · Client page and private coach notes

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-35 in `docs/DECISIONS.md` |
| **Date** | 30 Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D05.2: the client page (black header, section tabs, Profile and settings tab) and private notes with pin. |
| **Risk tier** | High (health and coaching notes about a person) |

## Context

Board "ClientCalendar2" shows the client page: a black header with the client's name, coach, goal, streak and status, and ten tabs (Calendar, Progress, Targets, Food log, Check-ins and notes, Goals, Training days, Equipment, Files, Profile and settings). Only some tabs have a task yet. The data model has no table for private notes about a client (`coach.activity_comments` holds a coach-only comment on one calendar item, not a note about the person).

## Options considered

| Criterion (weight) | A. New table `coach.client_notes` (proposed) | B. Reuse `activity_comments` with a private flag |
|---|---|---|
| Privacy | Pass | Fail: a note about the person would hang on a calendar item and vanish with it |
| Security (20%) | 4 | excluded |
| Maintainability (20%) | 5 | excluded |
| Reliability (15%) | 5 | excluded |
| Performance (15%) | 5 | excluded |
| Scalability (10%) | 4 | excluded |
| Cost (10%) | 4 | excluded |
| Integration (10%) | 4 | excluded |
| **Weighted** | **4.5** | excluded |

## Decision

1. **The client page** is one page per client with the header of the board and the ten tabs. Calendar keeps the "coming soon" screen until its own task. **Profile and settings** and **Check-ins and notes** are live; Progress, Targets, Food log, Goals, Training days, Equipment and Files show "Coming soon". The header shows only what the API knows (name, coach, goal, started, streak, status); the Message button is not shown (chat is not in the MVP).
2. **Private notes** live in a new table `coach.client_notes` (gym, client, author, body 1 to 2000 characters, pinned, created, edited). They are **private to the gym's coaches who can see the client**: the client never sees them and the client app has no access. The assigned coach and the head coach read them. The author edits their own note; the author or the head coach deletes one. Anyone who can read the client can pin or unpin any note. Pinned notes come first, then newest first. Notes are never written to a log or an audit row's values (the audit row records only that a note was added, edited or removed).
3. **Profile and settings** holds, for a client who has joined: the coach, started date, goal, the five coaching services (existing endpoint), tags, and Archive or Restore. Details owned by the client (birth date, phone, health) are **not** shown: they stay in the client app (CW-ADR-028).

## Why

A person-level note is a different thing from a comment on a workout, so it gets its own table and its own access rule. The tab list follows the board without pretending that unbuilt tabs work.

## Rejected

Reusing the comment table; showing the client's phone, date of birth or health details; a Message button (chat is not in the MVP).

## Consequences

- A migration adds `coach.client_notes` with row level security by gym.
- When a client moves to another coach, the old notes stay and the new coach can read them.
- Notes of an archived client stay readable and cannot be added to.

## Related decisions

CW-D-28 (own client link, read-only views), CW-D-34 (tags, archive), CW-D-29 (streak shown in the header), CW-D-22 (auth, open).

## Open points

1. Whether a new coach should see the notes written by the previous coach.
2. Whether notes need a limit per client.
3. Which tab should hold the notes if the owner prefers a tab of their own.

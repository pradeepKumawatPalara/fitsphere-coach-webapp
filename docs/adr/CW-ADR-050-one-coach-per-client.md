# CW-ADR-050 · One client has one coach

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-50 in `docs/DECISIONS.md` |
| **Date** | 3 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. The rule was stated in chat on 3 Dec 2026. |
| **Scope** | The business rule on who coaches a client: a client has exactly one assigned coach in a gym. Written down; no code change. |
| **Risk tier** | Medium (decides who sees a client, who is notified and whose numbers a client counts in) |

## Context

The business owner changed a rule: **one client is associated with one coach.** The system already works this way. `coach.client_links` has a unique index `client_links_one_active_coach` on `(gym_id, client_user_id)` where `status = 'active'` (migration 0002), and CW-ADR-028 states "One active coach per client per gym (a database rule)" while noting that a second coach per client could be added later with one migration. Until now the one-coach limit was a technical default of phase 1, not a recorded business rule. This entry makes it one.

## Options considered

Security, privacy and legal are pass/fail first; both options pass.

| Criterion (weight) | A. One coach per client (proposed) | B. Several coaches per client |
|---|---|---|
| Security (20%) | 5 (one owner of the data; the API check is a single comparison) | 3 (visibility and edit rights per coach) |
| Maintainability (20%) | 5 (already built) | 2 (changes the link table, every "my clients" query, alerts, notifications) |
| Reliability (15%) | 5 | 3 (who is notified, whose touchpoint counts) |
| Performance (15%) | 5 | 4 |
| Scalability (10%) | 4 | 4 |
| Cost (10%) | 5 (no work) | 2 (migration, API, UI, tests) |
| Integration (10%) | 4 (the client app shows one coach) | 2 (the client app would need to show several) |
| **Weighted** | **4.8** | **2.9** |

Scores are a proposal for the owner to review.

## Decision

A client has **one** assigned coach in a gym. The head coach sees every client of the gym but is not a second coach of anyone. A coach sees only their own clients.

## Why

It matches what is built, keeps one clear owner for each client's plan, alerts, notifications and compliance numbers, and needs no work.

## Rejected

- **Several coaches per client (co-coaching):** not needed for the MVP; it would change the link table, the "own clients" rule, notifications (CW-D-49 sends to the assigned coach only) and the client app.

## Consequences

- The "Coach" of a client is a single name everywhere (list, profile, export).
- Notifications, Needs attention and touchpoints already follow the one assigned coach; nothing changes.
- A client who needs a different coach is reassigned, not shared. The exact reassign flow is not defined here.
- Co-coaching would need a new decision that supersedes this one.

## Related decisions

CW-D-25 (schema, tenancy and assignment), CW-D-28 (own client link and read views), CW-D-49 (notifications go to the assigned coach), CW-D-20 (roles, still open).

## Open points

- Owner's approval.
- What happens to a client when their coach leaves or is deactivated: reassign to the head coach, or leave unassigned? Not decided in this entry.

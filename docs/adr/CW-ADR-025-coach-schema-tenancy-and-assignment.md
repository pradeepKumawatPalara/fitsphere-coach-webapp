# CW-ADR-025 · Coach schema, gym tenancy and client assignment

| | |
|---|---|
| **Status** | 🟡 Proposed (awaiting business-owner acceptance) |
| **Supersedes** | CW-ADR-005 (multi-tenancy by `gym_id`) |
| **Log entry** | CW-D-25 in `docs/DECISIONS.md` |
| **Date** | Nov 2026 |
| **Owner / approver** | Business owner *(approval pending)* |
| **Scope** | Data model for gyms, roles and client assignment; how gym isolation is enforced |
| **Risk tier** | High (a failure exposes one gym's client data to another) |

## Context

The approved requirements need gyms, an Admin (gym owner or manager) and Coaches, and a coach sees only their own clients. The existing database (`app` schema) has no gyms. It has `users`, `user_roles` (`personal`, `coach`, `head_coach`), and `links` (a client has one coach; a coach has one Head Coach). Every `app` table has row-level security (RLS) turned **on with no policies**, and the Android API connects as the table owner, so RLS blocks Supabase's own roles but **does not protect against an API bug**: the owner bypasses it.

Owner answers (Nov 2026): a gym is a new table; a coach has many clients; a client has **one active coach** at a time; we keep **our own** assignment table.

## Options considered (how gym isolation is enforced)

Scores are 1–5 per criterion (5 = best) using the framework weights. **Security, privacy and legal are pass/fail first.** Scores are the architect's proposal for owner review.

| Criterion (weight) | A. API checks and tests only (owner role; RLS on, no policies) | B. API checks and tests, plus RLS policies under a restricted database role | C. A separate database or schema per gym |
|---|---|---|---|
| Security / privacy gate | Pass, but one bug leaks data | Pass | Pass |
| Security (20%) | 3 | 5 | 5 |
| Maintainability (20%) | 4 | 3 | 2 |
| Reliability (15%) | 3 | 4 | 3 |
| Performance (15%) | 5 | 4 | 3 |
| Scalability (10%) | 4 | 4 | 2 |
| Cost (10%) | 5 | 4 | 2 |
| Integration (10%) | 4 | 3 | 2 |
| **Weighted score** | **3.90** | **3.90** | **2.90** |

A and B tie on the weighted score. B is proposed because the data is personal and high risk (Tier 2 proposed), and a single bug in A would expose another gym's clients.

## Proposed decision

1. **New schema `coach`**, owned by this repo's migrations. The coach API never writes to `app`.
2. **Gyms:** `coach.gyms`, and `coach.gym_members` (user → gym, role `admin` or `coach`, active flag). Admin and Coach live here; `app.user_roles` is not changed.
3. **`gym_id`** on every coach table that holds gym data. The API reads the caller's gym and role from `coach.gym_members` by the Supabase user ID (a database lookup, as the existing API does for accounts). It never takes `gym_id` from the request.
4. **Client assignment:** our own `coach.client_assignments` (gym, coach user, client user, status active or ended, start and end dates, reason). A partial unique index allows one active coach per client; a coach may have many clients. `app.links` is not used.
5. **Enforcement (option B):** all `coach` tables have RLS on. The API connects as a restricted role that does not own them. Policies compare each row's `gym_id` with a per-request setting the API sets inside the transaction. The existing API-level checks, role-by-action policy module and mandatory cross-gym tests stay as well.

## Why

- Two independent layers: a bug in one does not by itself expose another gym.
- Keeps our data in our own schema and avoids changing the Android team's `app` tables.

## Rejected

- **A. API only:** a single missed filter leaks data.
- **C. Per gym schema or database:** heavy to migrate and monitor for many small gyms.
- **Reusing `app.links`:** would write into a table owned by the other repo; the phone MVP does not use it yet. Revisit if the phone app adds coach features.

## Consequences

- Every coach table has `gym_id`, an index on it, and an RLS policy; every endpoint has a cross-gym test.
- Admin-only actions (add coach, change role, bulk assign, export) are audit-logged.
- The per-request setting must be applied inside a transaction so it works through the transaction pooler.
- Existing Android users become gym clients by a membership or assignment row we add; deleting an account must also delete their `coach` rows (cascade from `app.users`).

## Related decisions

CW-ADR-003, CW-ADR-004, CW-ADR-005 (superseded), CW-ADR-020 (roles), CW-ADR-022, CW-ADR-023, CW-ADR-024.

## Open points

- **Read access to `app` tables.** A restricted role cannot read `app` tables today (RLS on, no policies). The coach API needs read access to clients' workouts, meals and weigh-ins. Options: (a) an Android-repo migration adding a read policy for our role, limited to users who are clients of a gym (recommended); (b) reading through the existing API over HTTP; (c) views or functions owned by the Android repo. This needs agreement with that repo's owner.
- What a client's data looks like once they leave a coach or a gym (history kept or not).
- Whether a coach can see their own gym's other coaches' clients (CW-ADR-020 point).
- Who creates the `app.users` row for an admin-created coach, given the existing sign-up rules (age confirmation, confirmed email): see CW-ADR-022.

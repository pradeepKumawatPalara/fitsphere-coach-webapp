# CW-ADR-052 · FitSphere admin onboards gyms; head coaches come only from an admin invitation

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-52 in `docs/DECISIONS.md` |
| **Date** | 4 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Scope and wireframes (board "06 · Admin · Gyms") were agreed in chat; the wireframes were approved on 4 Dec 2026. |
| **Scope** | Who creates a gym and its head coach; the FitSphere admin's Gyms page; the rule "one person, one gym"; removing self-serve gym creation from sign-up and the welcome page. |
| **Risk tier** | High (creates tenants and grants the head coach role; one account sees every gym) |

## Context

Until now anyone could sign up, name a team on `/welcome` and become its head coach (`POST /v1/coach/team`). The business wants FitSphere (Appbay Technology) to control which gyms exist and who runs them:

- One FitSphere **admin** account (Appbay Technology). Its credentials are created by an operator outside the app; the email is never stored in the repo.
- The admin sees every gym, with **counts only** (coaches, clients), never client names or plans.
- A gym's **head coach comes only from an admin invitation** for that gym. Nobody can create a gym from sign-up any more.
- **One gym per person.** The admin can invite coaches into any gym, promote a coach to head coach, replace the head coach by inviting a new person (who takes over on accept), and remove a coach who has no active clients.
- Emails are not sent (CLAUDE.md rule 10): every invitation returns a link to copy and share by hand.
- The head coach's own handover to another coach stays as it is (no admin approval).

## Options considered

Security, privacy and legal are pass/fail first. Option C fails privacy (the admin would read client data across gyms) and is excluded.

| Criterion (weight) | A. Platform admin table + admin-only API (proposed) | B. Admin as a special gym member | C. Admin reads gyms through Supabase directly |
|---|---|---|---|
| Security (20%) | 5 (separate access level `admin`; admin refused on every gym route; security-definer reads return counts only) | 3 (a member of every gym blurs tenancy; RLS rules get exceptions) | excluded |
| Maintainability (20%) | 4 (one table, a handful of functions, one route file) | 2 (every gym query must skip the admin) | — |
| Reliability (15%) | 4 (unique index: one pending head coach invite per gym; idempotent onboarding) | 3 | — |
| Performance (15%) | 4 (one aggregate query per page, paged) | 4 | — |
| Scalability (10%) | 4 | 3 | — |
| Cost (10%) | 4 | 3 | — |
| Integration (10%) | 4 (same invitation and accept flow as coaches) | 3 | — |
| **Weighted** | **4.2** | **3.0** | — |

Scores are a proposal for the owner to review.

## Decision

1. **Admin account.** `coach.platform_admins` (email, granted/revoked dates; RLS on, no grants) lists the admins. `coach.is_platform_admin(user)` and `find_account` tell the API who is an admin. Rows are added by an operator with SQL; there is no rule limiting it to one row. Revoking takes effect on the next request.
2. **Access.** A new access level `admin` in the API. Admin routes live under `/v1/coach/admin/gyms`; anyone else gets 403. An admin is refused (403) on every member route; `/v1/coach/me` answers `admin: true` with no team.
3. **Gyms page** (web `/gyms`, `_admin` layout): four tiles (Gyms, Active gyms, Need a head coach, Coaches), filter dropdowns (search, status, onboarded, sort), a paged table and, on click, the 2:8 split view with the gym summary. The admin menu shows only Gyms and a profile menu (name, theme, log out).
4. **Onboarding.** `POST /v1/coach/admin/gyms` with a `requestKey` (one gym per key; a replay returns the same gym). Gym details: name, phone, area, city, PIN code, state required; email, address line, GSTIN optional; time zone `Asia/Kolkata`. Optional head coach (first, last, email, mobile). A duplicate gym name is a warning, not a refusal.
5. **Head coach rules.** At most one pending head coach invitation per gym (unique index). An email that is an admin, a member of any gym, or has a live head coach invitation for another gym is refused (`INVITEE_IS_ADMIN`, `MEMBER_OF_ANOTHER_GYM`). Accepting a head coach invitation demotes the current head coach to coach (keeps their clients) and is audited.
6. **Admin actions:** edit gym details, invite a coach or head coach, resend (new link) or cancel an invitation, promote a coach, remove a coach with 0 active clients (never the head coach). Every action writes the gym's audit log with field names only, no personal data.
7. **Self-serve removed.** `POST /v1/coach/team` answers `TEAM_CREATION_DISABLED`. Sign-up has no role cards or gym name; `/welcome` lists invitations to join or says "Waiting for an invitation".

## Why

It gives FitSphere control over who runs each gym, keeps tenants strictly apart (the admin never becomes a gym member and sees counts only), and reuses the existing invitation and accept flow.

## Rejected

- **Admin as a member of each gym (B):** every gym-scoped query and RLS rule would need an exception.
- **Admin reading Supabase directly (C):** breaks architecture rule 1 and the privacy rule.
- **Self-serve gym creation kept alongside:** the business wants every gym to come through FitSphere.

## Consequences

- **Conflicts to approve:**
  - CLAUDE.md and CW-ADR-020 call the gym owner "Admin". In this decision "admin" means the **FitSphere platform admin**, and the gym owner is the **head coach**. CLAUDE.md wording should change (proposal below); CLAUDE.md is not edited until approved.
  - CLAUDE.md says API types are generated from OpenAPI. The new types in `src/lib/api.ts` are hand-written, as the existing ones in that file already are.
  - Rule 10 (no emails) is kept: admin invitations are link-only, even when Resend is configured.
- Existing tests changed because the rules changed, not to make them pass: the team creation tests now expect `TEAM_CREATION_DISABLED` and the "Waiting for an invitation" page. The API test harness onboards each head coach through the admin API.
- The old per-email head-invite rule is replaced by the `invite_blockers` function check (it also covers members of other gyms and admins).
- Gyms made before this change show in the list. They have no phone or address until the admin edits them.
- **Proposed CLAUDE.md wording** (for approval): "Who uses it — **FitSphere admin** (Appbay Technology): onboards gyms, invites each gym's head coach, sees every gym with counts only. **Head coach**: runs one gym, manages its coaches. **Coach**: manages their own clients."

## Related decisions

CW-D-20 (roles, open: this decision answers part of it), CW-D-22 (auth provider), CW-D-25 (tenancy), CW-D-31 (invitation link preview and invite-led sign-up), CW-D-50 (one coach per client).

## Open points

- Owner's name and approval date.
- Admin second factor (AC-AUTH-08, CW-D-22).
- Whether an admin may delete or archive a gym (not in this scope).
- What happens to a removed coach's history (kept; they are deactivated, not deleted).
- When emails can be sent (verified domain), whether admin invitations should be emailed too.

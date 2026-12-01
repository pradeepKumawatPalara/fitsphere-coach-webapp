# CW-ADR-030 · Client invitations, the accept function and the dev-only simulated accept

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-30 in `docs/DECISIONS.md` |
| **Date** | 30 Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D04.3: how a client is invited, what an invited client is, the single function that turns an acceptance into an active client, and how we test acceptance before the client app can do it |
| **Risk tier** | High (creates a person's access to a gym; stores an email address) |

## Context

The Clients board has an **Invited** view and an **Add client** dialog. `coach.invitations` already has `kind = 'client'`, the invited coach, the chosen services and an expiry (CW-ADR-028: the link is the consent record, created only on acceptance). How a real client accepts in the Android app is still open (C-D7), and CLAUDE.md rule 10 says no emails are sent for now. We need a way to test the whole flow without the client app, and we must not let the coach API write the client app's `app` schema.

## Options considered

Security, privacy and legal are pass/fail first; an option that lets production create client accounts through the coach API fails the gate. Scores are 1–5 (5 = best), a proposal for the owner to review.

| Criterion (weight) | A. Simulate through a SQL function shipped in a normal migration | B. Dev-only SQL file run by a script; API route gated by a setting | C. Seed script only, no API route or switch |
|---|---|---|---|
| Security / privacy gate | **Fail**: the function that creates users exists in production | Pass | Pass |
| Security (20%) | excluded | 4 | 5 |
| Maintainability (20%) | excluded | 3 | 4 |
| Reliability (15%) | excluded | 4 | 4 |
| Performance (15%) | excluded | 5 | 5 |
| Scalability (10%) | excluded | 4 | 4 |
| Cost (10%) | excluded | 3 | 4 |
| Integration (10%) | excluded | 5 (the board asks for a switch) | 2 (no switch in the UI) |
| **Weighted** | excluded | **4.0** | **4.1** |

C scores marginally higher but does not give the dev-only switch the board and task D04.3 ask for, so B is proposed. Architect note: if the owner drops the switch, C is simpler and safer.

## Decision

1. **An invited client is a pending row in `coach.invitations`** (`kind = 'client'`). No new table or column. A `coach.gym_clients` row and a `coach.client_links` row exist only after acceptance.
2. **One database function does the acceptance**, `coach.accept_client_invitation(invitation_id, client_user_id)` (migration 0013), used by the simulated accept now and by the real client-app path later (which will find the invitation by its token first). It marks the invitation accepted, creates the client with the five service flags, links the client to the invited coach, gives the client the tags named on the invitation and writes an audit row, in one transaction. It returns a word (`accepted`, `not_found`, `not_pending`, `expired`, `coach_unavailable`, `already_client`) instead of raising, so the API can answer correctly and roll back. **It runs with the caller's rights, not as `security definer`:** row level security keeps it inside the request's gym, and it adds no power the API role did not already have there. *(Slice 4a added `coach.client_exists_by_email`.)*
3. **The simulated accept is development only (option B).** The fake client account (`app.users`, `app.profiles`) is created by a SQL file `api/dev/simulated-accept.sql` (installs `coach_dev.simulate_client_account`), run with `npm run dev:install` and removed with `npm run dev:uninstall`, never by a migration, so production never has it. The API route exists only when `ALLOW_SIMULATED_ACCEPT=true` (otherwise the address answers 404), is head coach only, answers 503 when the dev function is not installed, and the API refuses to start with the setting on while `NODE_ENV=production`. The fake account uses an email ending `@seed.fitsphere.test` and has no login, so `npm run seed:remove` deletes it.
4. **No email, no guessed link.** The API creates the invitation and returns a link only when `CLIENT_INVITE_URL` is set; otherwise `delivery: 'none'`. Client and coach invitations share one limit of 20 a day per person.
5. **Who invites:** any coach for their own clients; the head coach for any coach. A coach naming another coach is refused.

## Why

It reuses the schema CW-ADR-028 already settled, keeps the `app` schema read-only for the coach API, puts the one rule that creates access (acceptance) in one tested place, and keeps the test shortcut out of production by construction.

## Rejected

A new `invited` status on `coach.gym_clients` (would create a client row before consent); the simulated accept as a normal migration (option A); sending a client invitation by email (rule 10); inventing the client app's accept URL.

## Consequences

- Until C-D7 is decided, a real client cannot accept: invitations created in production wait until that flow exists.
- The Invited view can fill with invitations that expire after 7 days; the coach can resend or cancel them.
- The dev SQL file must be kept in step with the `app` table definitions in the client repo. It was written from the seed script and the test stub of `app`; it has not been run against the real database yet.

## Related decisions

CW-D-19 (MVP scope), CW-D-20 (roles, still Proposed), CW-D-25 and CW-D-28 (tenancy, own client link), rule 10 in CLAUDE.md.

## Open points

- C-D7: how a real client accepts, and the link or app deep link the coach shares.
- Whether an archived client's email may be invited again, or must be restored instead (D05.1).
- Whether client invitations should count toward the same daily limit as coach invitations in the long run.

# CW-ADR-033 · Add a client directly: active at once, joins the app on first login

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-33 in `docs/DECISIONS.md` |
| **Date** | 30 Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D04.3: what happens when a coach adds a client. Replaces, in part, CW-ADR-030 (invitation, accept and the simulated accept for *adding* a client) and CW-ADR-032 (details kept on an invitation). Cross-repo: needs a function from the client repo before it can run in production. |
| **Risk tier** | High (creates a person's identity record and gives a coach access to a person who has not yet signed up) |

## Context

The owner decided (30 Nov 2026) that adding a client should not need an invitation link or an email (no sending domain yet, CLAUDE.md rule 10; the client app's accept path, C-D7, is still open). Instead:

- the client is **active straight away**, so the coach can plan their calendar and add workouts at once;
- the details the coach filled are in the client's profile and targets, and the client **sees them when they log in** to the client app with the same email;
- **one email can be an active client only once inside one gym**; the same person may be a client of several gyms.

Two facts limit how this can be built: every coach table points at the client's row in the client app's `app.users`, and that row needs a login identity and a timestamp of the person's own 18+ confirmation. A person who has not signed up has neither, and the coach API must not write the client app's tables or invent a consent (CW-ADR-028).

## Options considered

Security, privacy and legal are pass/fail first. A failed option is excluded, not scored. Scores are 1–5 (5 = best), a proposal for the owner to review.

| Criterion (weight) | A. The client repo provides a pending user; the coach API calls it (proposed) | B. The coach API inserts `app.users` itself with an invented age confirmation | C. Keep the invitation and accept flow |
|---|---|---|---|
| Privacy / consent gate | Pass: the client app owns the row, and the age confirmation is taken from the person when they claim it | **Fail**: records a confirmation the person never gave; the coach API writes `app` | Pass |
| Security (20%) | 4 | excluded | 5 |
| Maintainability (20%) | 4 | excluded | 3 |
| Reliability (15%) | 4 | excluded | 3 (the client must act before anything works) |
| Performance (15%) | 5 | excluded | 5 |
| Scalability (10%) | 4 | excluded | 4 |
| Cost (10%) | 3 (needs client-repo work) | excluded | 4 |
| Integration (10%) | 3 (blocked until the client repo ships) | excluded | 2 (needs a link and an email we do not have) |
| **Weighted** | **3.9** | excluded | **3.6** |

A is proposed and is the owner's decision. Architect note: until the client repo ships the function, only the development stand-in can run it, so production cannot add clients; C remains available as the fallback.

## Decision

1. **Adding a client creates an active client at once.** One API call, `POST /v1/coach/clients`, does it in one transaction: a pending user is created (point 2), then `coach.add_client_direct` adds the `gym_clients` row (goal, referred by, time zone, the five switches), the coach link and an audit entry. No invitation, link or email.
2. **The pending user is created by the client repo's function, not by us.** Required from the client repo: a function that creates an `app.users` row in a `pending` state (no login yet, no age confirmation yet) from an email, a name and the optional profile and targets, and returns its id; and a claim step that, when a person signs up or logs in with that confirmed email, takes the pending row, asks for the age confirmation then, and keeps the profile and targets. Until it exists the coach API answers **503 `ADD_CLIENT_UNAVAILABLE`** in production.
3. **A person who already has a FitSphere account cannot be added this way.** Linking a coach to a real account without that person's acceptance would break the consent rule of CW-ADR-028. That case needs the invitation flow (CW-ADR-030, still in the code) or a consent step, and is an open point.
4. **Development stand-in.** `coach_dev.create_pending_client` (installed by `npm run dev:install`, never by a migration) plays the client repo's function so the whole coach side can be built and tried. It takes **any email** (owner's choice, 2026-11-30; it first accepted only `@seed.fitsphere.test`). Risk accepted: the database is shared with the client app's beta, and a real person's email gets a placeholder login, so they are not linked to it when they sign up until the claim step exists; `npm run seed:remove` deletes only `@seed.fitsphere.test` rows. It is on only when `ALLOW_SIMULATED_ACCEPT=true`, which the API refuses to start with in production.
5. **One active client per email inside one gym** is checked in the API (a clear message) and held by the database: `coach.gym_clients` has the key `(gym_id, client_user_id)`, and the same email resolves to the same pending user, so a second add in the same gym is refused even if two coaches add at once. The same email in another gym is allowed. An email with a pending invitation in the gym is also refused.
6. **Details and privacy (CW-ADR-032 limits stay):** every detail is optional and is checked against the client app's limits; the profile and targets go only to the client app's pending user and are never kept on a coach table, never returned by a list, never logged; the audit entry records only which kinds of detail were given.
7. **The invitation routes stay** for people with an existing account and for invitations already sent. Add client no longer uses them.

## Why

It gives the coach the immediate, active client they asked for without a link or an email, and without the coach API creating a person's account or a consent they did not give.

## Rejected

Inserting `app.users` from the coach API with an invented age confirmation (option B); dropping the foreign keys from every coach table to `app.users`; linking a coach to an existing real account by email alone.

## Consequences

- **Production waits on the client repo.** Until the pending-user function and the claim step exist, Add client works only with the development stand-in, which takes any email (owner's choice, 2026-11-30). The stand-in row has a placeholder login, so a real person who later signs up with that email is not linked to it until the claim step exists; `npm run seed:remove` deletes only `@seed.fitsphere.test` rows.
- The "Invited" list shrinks to old invitations and people who must accept; "Simulate accept" is no longer part of adding a client.
- A client the coach added has no logs, no weight and no app activity until they log in, so the compliance and needs-attention numbers (CW-ADR-029) will show "no data" for them.
- If the person never logs in, the pending row and the coach's access to a person who never consented stay. A time limit or an expiry for unclaimed pending clients is needed (open point 2).

## Related decisions

CW-D-25 and CW-D-28 (tenancy, own client link), CW-D-30 (client invitations, partly replaced), CW-D-32 (client details, partly replaced), CW-D-29 (compliance), the client repo's C-D7 and Q-059, rule 10 in CLAUDE.md.

## Open points

1. The exact name, inputs and states of the client repo's pending-user function, and the claim step; who changes the shared API or a trigger.
2. What happens to a pending client who never signs up (a limit such as 30 or 60 days, and whether the coach is told).
3. Adding a person who already has an account: invitation, or a consent step in the client app.
4. Whether the client sees which coach and gym added them before they confirm.

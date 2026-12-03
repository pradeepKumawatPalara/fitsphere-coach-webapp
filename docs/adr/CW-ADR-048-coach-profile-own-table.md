# CW-ADR-048 · A coach's profile details for a client are kept in our own table and read by the client app's API

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-48 in `docs/DECISIONS.md` |
| **Date** | 3 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. The FitSphere owner decided on 3 Dec 2026 (FitSphere decision D-184); this side's approval is still to be recorded. |
| **Scope** | Where the profile details a coach fills are saved (Add client, the invitation's acceptance, and the profile part of `PATCH /v1/coach/clients/:id/details`), the read function the client app's API calls, the plan-version change, and the Profile tab's Personal details card and drawer. Migration 0025. Changes the profile part of CW-ADR-045, as CW-ADR-046 changed its targets part. |
| **Risk tier** | High (a person's name, date of birth, phone and address, shown locked in their own app) |

## Context

CW-ADR-045 saved a coach's profile changes through a function the client repo would provide, and answered `503 DETAILS_UNAVAILABLE` until it existed. FitSphere's owner decided (D-184) that every profile detail a coach fills takes preference over the client's own and shows locked on the phone, and that FitSphere will **not** provide a function that writes `app.profiles`. Their Q-059 is answered for the profile: a coach may read and set an active client's name, date of birth, sex, height, phone and address. Never the photo, weigh-ins or the sign-in email.

## Options considered

Security, privacy and legal are pass/fail first. Scores 1–5 (5 = best), a proposal for the owner.

| Criterion (weight) | A. Our own table, read by the client API (decided by FitSphere's owner) | B. A client-repo write function | C. Coach API writes `app.profiles` |
|---|---|---|---|
| Privacy / consent gate | Pass: the client API stays the only writer and marks the details as the coach's | Pass, but declined by the client team | **Fail** (CW-ADR-028) |
| Security (20%) | 5 | excluded | excluded |
| Maintainability (20%) | 4 (same pattern as targets) | excluded | excluded |
| Reliability (15%) | 4 | excluded | excluded |
| Performance (15%) | 4 | excluded | excluded |
| Scalability (10%) | 4 | excluded | excluded |
| Cost (10%) | 3 | excluded | excluded |
| Integration (10%) | 4 | excluded | excluded |
| **Weighted** | **4.2** | excluded | excluded |

## Decision

1. **Table (CP1).** `coach.client_profiles`, one row per gym and client: first and last name, date of birth, sex, height (cm), phone (10 digits), address (line 1, line 2, city, state, PIN, whole or none), goal, set by, set at. Row level security by gym; the API role can read, insert and update, **not delete**. It goes with the client when the client leaves the gym.
2. **Saving (CP2).** `coach.save_client_profile` merges what the coach typed into the row: a detail not given keeps what is saved (a blank box means "leave as it is"); the address is replaced only as a whole. Add client (direct add and the invitation's acceptance) saves the name, the profile details and the goal there; the suggestion is then still removed from the invitation, so there is one copy. The Profile tab's PATCH saves the profile part there: no client-repo function, no 503.
3. **Who may change it (Q-SPC2).** The client's coach and the gym's head coach while the client is active, as for targets.
4. **Validation.** The API and the forms use the client app's own rules, so nothing is saved that the phone would drop: names of letters, spaces and `. ' -` (2 to 60 characters joined), 18 or older and not before 1900, the four sexes, height 50 to 300 cm, a 10-digit Indian mobile starting 6 to 9, address line 1 of 3 to 100 characters, city and state of 2 to 60 letters, spaces, `.` or `-`, a 6-digit PIN not starting with 0, the five goals. This also applies to Add client and invitations.
5. **Read function (CP3).** `coach.client_profile_v1(uuid) returns jsonb`, security definer, granted to no role, as `client_targets_v1`. Shape `{ version, coach: { name }, profile: { firstName, lastName, dateOfBirth, sex, heightCm, phone, address, goal, setAt, setByName } }`; a detail the coach never filled is absent; `profile` is null when nothing was filled; no coach: `{"version":"0","coach":null,"profile":null}`. Only the gym of the latest started link. Never the email.
6. **One `setAt` and `setByName` for the whole profile (Q-SPC3)** is enough for us: the row keeps one author and time.
7. **Plan version (CP4).** A changed value raises the client's plan version once per save; saving the same details again does not. A rename of whoever saved the profile raises it too (for `setByName`).
8. **Show (CP7).** The Personal details card and drawer show the coach's value of each detail first, then the client's own from `coach_read.client_details`. The drawer now has First name and Last name boxes; the email stays read-only.
9. **Dev stand-ins (CP6).** `coach_dev.create_pending_client` writes only the fake account's name into `app.profiles`; `coach_dev.update_client_details` is removed.
10. **Stub (CP5).** `api/test/coach-profile-contract-stub.sql`, with the same fixed `client_plan_version_v1` value as the other stubs; a test keeps its keys equal to the real answer. Never applied to a shared database.

## Why

The client API stays the only writer of the client's profile, so a coach's detail arrives marked, named and locked, and the phone is told when it changes. It is the same path as coach-set targets.

## Rejected

A client-repo write function (declined); the coach API writing `app.profiles` (CW-ADR-028); keeping the 503 until a function comes (none will).

## Consequences

- Production can save profile details now; the phone shows them only once FitSphere's side is deployed and 0025 is on `fitsphere-dev`.
- The client's own name in lists (`coach_read.client_names`) changes only after the client's next sync; the client page's card shows the coach's name at once.
- The goal is kept in two places: `coach.gym_clients.goal` (the coach's working copy, as before) and `coach.client_profiles.goal` (what the phone is told). The Profile tab cannot change the goal yet.
- A person who is a client of two gyms has a row per gym; the phone reads only the gym of the latest started link.

## Related decisions

CW-D-28 (client app contract), CW-D-32 and CW-D-33 (client details on adding), CW-D-43 (plan-change broadcast), CW-D-45 (its profile part is changed by this), CW-D-46 (coach-set targets, the same pattern).

## Open points

1. Should the Profile tab also let the coach change the goal (and send it to the phone)?
2. Our dates for CP1 to CP5 (FitSphere's Q-SPC1).

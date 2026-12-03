# CW-ADR-045 · A coach reads and edits a client's profile details and daily targets

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-45 in `docs/DECISIONS.md` |
| **Date** | 2 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Asked for in chat on 2 Dec 2026 ("write the ADR and build the personal details and targets cards"). |
| **Scope** | The "Personal details & address" and "Daily targets" cards of the client's Profile and settings tab (board 02i \| 5), and the two API calls behind them. Migration 0023. Cross-repo: needs a write function from the client repo before it can run in production. |
| **Risk tier** | High (a coach reads and changes a person's date of birth, phone, address and health targets) |

## Context

CW-ADR-033 point 6 says the details a coach types when adding a client go to the client app's own rows (`app.profiles`, `app.targets`) and are "never kept on a coach table, never returned by a list, never logged". Nothing lets the coach see or change them afterwards. The owner chose the compact Profile board (02i \| 5), which shows these two cards, and asked for them to be built.

Two facts limit how:

- **Reading.** `coach_read.client_profiles` exists but is deliberately **not granted** to the coach API. The reason is the client repo's open question Q-059: may a coach read a client's profile? The names-only view `coach_read.client_names` was added as a narrower step (migration 0011).
- **Writing.** The coach API role cannot write the `app` schema (CW-ADR-028), and a coach must not write a person's rows by a side door. The client repo provides functions for that (CW-ADR-033 point 2, CW-ADR-040).

## Options considered

Security, privacy and legal are pass/fail first. A failed option is excluded, not scored. Scores are 1–5 (5 = best), a proposal for the owner to review.

| Criterion (weight) | A. A narrow read view, and a client-repo write function the coach API calls (proposed) | B. The coach API writes `app.profiles` and `app.targets` itself | C. Keep these details out of the web app |
|---|---|---|---|
| Privacy / consent gate | Pass: the client repo's function is the only writer, and the owner of the data decides who may call it | **Fail**: the coach API would write rows owned by the client app (CW-ADR-028) | Pass |
| Security (20%) | 4 | excluded | 5 |
| Maintainability (20%) | 4 (a view and a function are a stable contract) | excluded | 5 |
| Reliability (15%) | 4 | excluded | 5 |
| Performance (15%) | 5 | excluded | 5 |
| Scalability (10%) | 4 | excluded | 5 |
| Cost (10%) | 3 (client-repo work) | excluded | 5 |
| Integration (10%) | 3 (blocked until the client repo ships) | excluded | 2 (the coach cannot see what they entered; the owner asked for the cards) |
| **Weighted** | **3.8** | excluded | **4.6** |

C scores higher but does not do what the owner asked for. The owner's decision is A. Architect note: C stays available if Q-059 is answered "no".

## Decision

1. **Read.** A new view `coach_read.client_details` carries, for the clients of the gym set for the request: email, date of birth, sex, height, phone, the address parts and the latest weigh-in. It does **not** carry the name, the photo or anything else in `app.profiles`. It is granted to `coach_api` (migration 0023). `coach_read.client_profiles` stays ungranted.
2. **Targets are read** from the already-granted `coach_read.targets`: the latest row for each kind.
3. **`GET /v1/coach/clients/:id/details`** returns `{ details: { email, profile, targets, currentWeightKg } }`. Who may call it follows `GET /v1/coach/clients/:id/services`: the assigned coach for their own client, the head coach for any active client of the gym; anyone else, another gym or an archived client gets 404. Each call writes an audit entry `client.details.read` with no values.
4. **Write.** **`PATCH /v1/coach/clients/:id/details`** takes `{ profile?, targets? }` with the same limits as Add client (CW-ADR-032: 18 or older, a 10-digit Indian mobile, a whole address or none, and the targets' ranges). It sends only the fields given to a function the **client repo** provides, which changes the client's own profile and adds today's target rows. Until that function exists the API answers **503 `DETAILS_UNAVAILABLE`** in production. The development stand-in `coach_dev.update_client_details` (in `api/dev/simulated-accept.sql`, never a migration) plays it, only when `ALLOW_SIMULATED_ACCEPT=true`.
5. **What a coach cannot change here:** the client's name and email. They are the client's identity and sign-in; the card shows them read-only. A value cannot be cleared from here, only replaced (a blank box means "leave as it is").
6. **Targets** are saved as a new value for today (the client app keeps one value per kind per day), with the coach recorded as who set it. Body weight is kept in grams in `app.targets` (kg × 1000) and height in millimetres in `app.profiles` (cm × 10); the API converts both ways.
7. **Privacy.** The two calls never log values. The write's audit entry `client.details` records which kinds were changed (`profile`, `targets`), never the values. The web app shows the details only on this tab and never copies them into a list, a CSV export or a notification.

## Why

It gives the coach what the owner asked for without the coach API writing another app's tables, and keeps a clear point (one view, one function) where the client repo can say no.

## Rejected

Granting `coach_read.client_profiles` as it is (it carries more than the card needs); writing the `app` tables from the coach API; keeping the details in a copy on a coach table (two sources that drift, against CW-ADR-033 point 6).

## Consequences

- **Production waits on two answers from the client repo:** Q-059 (a coach may read a client's profile) and the write function (name, inputs, and who may call it). Until then reading works only if the view is granted and the answer is yes, and editing works only with the development stand-in.
- Migration 0023 adds the view and its grant. Removing the grant later turns the card into an error state; the page still works.
- A change the client makes in the phone can overwrite a coach's edit and the reverse: the last write wins. The card shows what is there when it loads.
- CW-ADR-033 point 6 is **narrowed, not replaced**: the details are still never returned by a list or logged, but one client's details can now be read and changed on the client page.

- **Changed on 3 Dec 2026 by [CW-ADR-046](CW-ADR-046-coach-set-targets-own-table.md):** the targets part (decisions 2, 4 and 6 above) no longer goes through a client-repo function. A coach's targets are saved in our own table `coach.client_targets` and the client app's API copies them at its sync. Only the profile part still waits on the client repo's function and Q-059.
- **Changed on 3 Dec 2026 by [CW-ADR-048](CW-ADR-048-coach-profile-own-table.md):** the profile part (decisions 1, 4 and 6) no longer goes through a client-repo function either. A coach's profile details are saved in our own table `coach.client_profiles`, and the client app's API copies them at its sync. The 503 `DETAILS_UNAVAILABLE` answer is gone.

## Related decisions

CW-D-28 (the own-client link and read views), CW-D-32 and CW-D-33 (client details on adding), CW-D-35 (the client page), CW-D-40 (functions the client repo provides).

## Open points

1. Q-059: may a coach read a client's profile? Does a client have to agree first (a switch in the client app)?
2. The client repo's write function: its name, inputs, whether the client is told when a coach changes their details.
3. Should a coach be able to clear a value (for example remove a phone number)?
4. Should the head coach, and a coach for a client they no longer coach, see the details?

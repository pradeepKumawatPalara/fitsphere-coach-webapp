# CW-ADR-032 · Client details the coach can fill when adding a client

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-32 in `docs/DECISIONS.md` |
| **Date** | 30 Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D04.3: which details the Add client dialog collects, where they are kept until the client accepts, and what happens to them. Changes `coach.invitations`, the client invitation API and the Add client dialog. |
| **Risk tier** | High (date of birth, phone, address and health targets are personal data) |

## Context

The Add client dialog collected only a name, an email, a coach and the five service switches. The client app (`app.profiles`, `app.targets`) holds much more about a person, and coaches want to fill it in when they add a client. All of it is optional.

Two rules in this project limit what we can do (`docs/DATABASE_TABLES_FOR_REVIEW.md` section 4 and CW-ADR-028): **the client owns their profile and it is private**, and **the coach API never writes the client app's `app` schema**. What a coach may read of a profile is still open in the client repo (Q-059), and how a real client accepts is open too (C-D7). So a coach cannot write a client's profile, and the details have nowhere to go until the client accepts.

## What the client app stores (read from the live database, 30 Nov 2026)

- `app.profiles`: name (1–60), date of birth, sex (female, male, other, prefer not to say), height 50–300 cm, phone (`+91` and 10 digits starting 6–9), address (line 1, line 2, city, state, 6-digit PIN; line 1, city, state and PIN all together or none), photo.
- `app.targets` (kinds and limits): calories 0–10000, protein 0–500 g, carbs 0–1000 g, fat 0–1000 g, fibre 0–200 g, steps 0–200000, weekly workouts 1–14, water 500–6000 ml, body weight 20–300 kg.
- Coach-owned, on `coach.gym_clients`: goal, referred by (1–100), time zone.

## Options considered

Security, privacy and legal are pass/fail first; a failed option is excluded, not scored. Scores are 1–5 (5 = best), a proposal for the owner to review.

| Criterion (weight) | A. Keep the details on the invitation, apply the coach-owned ones on accept, hand the rest to the client app (proposed) | B. Write them straight into the `app` tables when the invitation is created | C. Collect only the coach-owned details |
|---|---|---|---|
| Privacy / ownership gate | Pass: personal details stay on a pending invitation, are never shown back, and are removed when the invitation ends | **Fail**: writes a person's profile before they consent, and the coach API must not write `app` | Pass |
| Security (20%) | 3 | excluded | 5 |
| Maintainability (20%) | 4 | excluded | 5 |
| Reliability (15%) | 4 | excluded | 5 |
| Performance (15%) | 5 | excluded | 5 |
| Scalability (10%) | 4 | excluded | 5 |
| Cost (10%) | 3 | excluded | 5 |
| Integration (10%) | 4 (the owner asked for all details; the hand-over waits on C-D7) | excluded | 2 (does not give the coach the fields they asked for) |
| **Weighted** | **3.8** | excluded | **4.6** |

C scores higher and is the safer choice; it was offered to the owner, who chose A ("everything, as suggestions"). Architect note: if the client app team does not agree a hand-over (open point 1), the personal details would never reach the client, and C is then the better design.

## Decision

1. **All details are optional.** Nothing is required beyond name, email and coach.
2. **One new column, `coach.invitations.details` (jsonb, max 4 KB, migration 0014).** It holds `goal`, `referredBy` and `timeZone` (coach-owned), and `profile` (date of birth, sex, height, phone, address) and `targets` (the nine kinds above) as *suggestions for the client's own profile and targets*.
3. **Validated like the client app:** the API checks every field against the client app's own limits above, and a date of birth must be in the past and 18 or older (the client app requires 18+). A phone is saved in the form `+91XXXXXXXXXX`.
4. **On acceptance,** `coach.accept_client_invitation` (replaced in migration 0014) copies the coach-owned `goal`, `referredBy` and `timeZone` onto `coach.gym_clients`, and **removes `profile` and `targets` from the invitation**. The coach API does not write them anywhere: handing them to the client app is part of C-D7. The dev-only simulated accept applies them to its fake account so the flow can be tried.
5. **Personal details are never returned by any list or detail route**, never written to the audit log (it records only which kinds of detail were given), and never logged. Cancelling an invitation removes them too.

## Why

It gives the coach the fields they asked for without breaking the ownership rules: the details are the coach's suggestion, they stay on a pending invitation, and they leave it the moment the invitation ends.

## Rejected

Writing `app.profiles` or `app.targets` from the coach API; collecting the details but throwing them away; showing a pending client's details back in the Invited list.

## Consequences

- Until C-D7 is decided, personal details typed by a coach reach nobody in production: they are removed when the invitation is accepted, cancelled or replaced, and a real client cannot accept yet.
- Expired invitations keep their details until the coach resends or cancels them.
- The new fields add a date of birth and phone to the data we hold: they need to be covered in the privacy notice and the export rules (AC-CSV-08).

## Related decisions

CW-D-25 and CW-D-28 (tenancy, own client link, read views), CW-D-30 (client invitations), the client repo's Q-059, rule 10 in CLAUDE.md.

## Open points

1. **The hand-over:** how the client app receives `profile` and `targets` when the client accepts (C-D7), and whether the client confirms them first. Until it exists the details are not used.
2. Removing the details of invitations that expire and are never touched again (a scheduled clean-up, for example 30 days after expiry).
3. Whether the coach may later see a client's profile once Q-059 is decided.

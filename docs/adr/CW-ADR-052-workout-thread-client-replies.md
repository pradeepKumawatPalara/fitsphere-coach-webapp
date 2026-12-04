# CW-ADR-052 · A client can reply to a coach's comment: one thread per workout, delivered live

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-52 in `docs/DECISIONS.md` |
| **Date** | 4 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Direction chosen in chat on 4 Dec 2026: one flat thread per workout, a message may name an exercise, the phone's own exercise comment stays a separate log, the client team builds the phone side, version 1 is real time like a chat app, and a "Client replied" tag on Needs attention. |
| **Scope** | The client's side of the conversation on a calendar workout: the functions the client app calls, the live events, the version check, limits and privacy. Migration 0031, `api/test/client-thread-contract.test.ts`, brief `docs/specs/D07.10-thread-client-team-brief.md`. The coach's own screens and the coach's live stream are CW-ADR-053 and later tasks. |
| **Risk tier** | High (messages are health-adjacent personal data, sent to a phone) |

## Context

A coach can already comment on a client's workout (D07.2, `coach.activity_comments`). The client cannot answer: the phone's per-exercise comment is one string inside the client app's `app.coach_workout_progress` that the coach reads but cannot reply to. The owner wants a conversation that feels like a chat app. The client team builds the phone side and, by their own rule (D-169), their API never reads our tables: it calls functions we own and passes only the signed-in user's id. The project once hit 11 GB of data transfer in a month, so the phone must not poll.

## Options considered

Security, privacy and legal are pass/fail first. Scores are a proposal for the owner to review.

| Criterion (weight) | A. Our own functions, thread in `coach`, events on the existing private channel (proposed) | B. The phone writes the reply into the client app's tables and we read it back | C. The client API reads and writes `coach.*` directly |
|---|---|---|---|
| Security (20%) | 4 (owner-only functions, self only, private notes cannot leave) | 3 (a second copy of health text, two places to protect) | 1 **fails**: breaks the agreed boundary (D-90, CW-ADR-040) |
| Maintainability (20%) | 4 (one contract, versioned `_v1`) | 2 (sync both ways, ids in two schemas) | excluded |
| Reliability (15%) | 4 (idempotent post, catch-up by id) | 3 | excluded |
| Performance (15%) | 4 (message streamed, one cheap version read) | 3 | excluded |
| Scalability (10%) | 4 | 3 | excluded |
| Cost (10%) | 4 | 2 (their migration and release) | excluded |
| Integration (10%) | 4 (same pattern as the plan functions) | 2 | excluded |
| **Weighted** | **4.0** | **2.6** | excluded |

## Decision

1. **One flat thread per published workout** (`coach.activity_comments` of a `calendar_activities` row of type `workout`). A message may name one exercise of that workout (new column `workout_exercise_id`, set to null if the exercise is removed). The client's messages are rows of the same table with the client as `author_user_id`.
2. **Three owner-only functions** (migration 0031; run as the owner role, which the client API uses, so no grant): `coach.client_conversation_v1(client, workout, after_message_id)`, `coach.client_post_comment_v1(client, workout, body, exercise, client_message_id)` and `coach.client_conversation_version_v1(client)`. Each passes only the signed-in user's id and filters by an active link and an active gym client with training on. The post checks: body 1 to 2000 characters, a published workout of the client in the last 120 days, the exercise belongs to the workout, **20 messages an hour**, and answers a retry with the same `client_message_id` with the first message. Refusals are `VALIDATION_FAILED`, `NOT_FOUND`, `NOT_LINKED`, `ARCHIVED`, `TRAINING_OFF`, `RATE_LIMITED`. A draft, a rest day, an old workout or another client's workout reads as the same empty answer and posts as `NOT_FOUND`.
3. **Private notes never reach the client.** `thread_message_json` returns null for a private note, and no trigger sends one.
4. **Live delivery with content.** Triggers on `activity_comments` and `activity_reactions` send each client-visible change on the private channel `plan:<client user id>` (CW-ADR-043's channel and policy): `message_added`, `message_removed`, `reactions_changed`, each with the workout id and the new conversation version, and `message_added` with the message itself. A single counter per client (`coach.client_conversation_versions`, written only by those triggers) rises on each; the phone uses it to see that it missed something and then asks for "messages after id X".
5. **A client's reply is not a touchpoint.** No audit row is written for it (CW-ADR-029 counts coach actions).
6. **The send never fails a save**: errors inside it are swallowed, as in CW-ADR-043. A workout deleted with its comments sends nothing (the plan's own signal covers it).
7. **Not in contract 1:** reactions on a single message (they need a column and the client team has not agreed to show them), a client deleting or editing their own message, "seen" marks, a typing indicator, photos, video and voice.
8. **Push to a closed app is needed for a chat feel and is not built here.** It needs the client team's push service; the proposed way (a signed request with ids only) is in the brief and is its own task (D07.11).

## Why

The functions follow the pattern the client team already uses for the plan, so their API needs only thin routes and no new trust. Streaming the message removes the refetch that a bare "changed" signal causes. One counter keeps the check to a single indexed read.

## Rejected

- **The phone writes into `app` and we read it:** a second copy of health text and a contract change on their side.
- **Direct table access by the client API:** breaks the boundary both teams agreed.
- **Sending only a "changed" signal and refetching:** too slow and too chatty for a conversation.

## Consequences

- Migration 0031 adds two columns and an index on `activity_comments`, one table (row level security on, no policy, no grant), nine functions and four triggers. Additive only; run it as the owner role.
- The existing coach API already shows a client author (`fromClient`); it needs `exercise` and live updates later (CW-ADR-053).
- Message text travels in the Realtime payload over a private channel only its client can join. If Realtime is not provisioned on a project, nothing is sent and the phone relies on the version check and catch-up. **End-to-end delivery on `fitsphere-dev` is not proven** (CW-ADR-043's open point).
- Legal review of coach and client messages is needed before real users (the client repo's Q-049).
- The 20-an-hour limit is a constant in the function; changing it is a new migration.

## Related decisions

CW-ADR-043 (plan change broadcast), CW-ADR-040 (client read functions), CW-ADR-029 (touchpoints), CW-ADR-049 (notifications), CW-ADR-053 (coach live stream).

## Open points

- Owner's name and approval date.
- Can a client delete or edit their own message? Rate limit of 20 an hour: right?
- Reactions on a single message.
- Push to a closed app (the client team's service decides the route; the owner decides whether the push shows a text preview).
- Whether a draft workout allows a private coach note.

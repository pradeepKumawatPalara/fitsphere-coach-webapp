# CW-ADR-053 · The coach web app receives thread messages live through our API (server-sent events)

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-53 in `docs/DECISIONS.md` |
| **Date** | 4 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Option A chosen in chat on 4 Dec 2026. |
| **Scope** | How the coach web app learns of a new client message while a thread or the client list is open. Not built yet; this records the choice before the code. |
| **Risk tier** | High (carries client messages to a browser; long-lived connections on Cloud Run) |

## Context

The phone gets messages through Supabase Realtime (CW-ADR-052). The coach web app must not: `CLAUDE.md` rule 1 says the browser talks only to our Node.js API and never to Supabase. The owner wants a chat feel on the coach side too. The API runs on Google Cloud Run, which closes a request after its configured time limit.

## Options considered

| Criterion (weight) | A. The API streams to the browser (server-sent events) (proposed) | B. Short polling while a thread is open | C. The browser joins Supabase Realtime directly |
|---|---|---|---|
| Security (20%) | 4 (our API checks the coach and the client on every connection) | 5 | 1 **fails**: breaks rule 1 and needs Supabase keys in the browser |
| Maintainability (20%) | 3 (a stream endpoint and reconnect logic) | 5 | excluded |
| Reliability (15%) | 3 (connections drop; client catches up by id) | 4 | excluded |
| Performance (15%) | 5 (instant) | 3 (seconds of delay, constant requests) | excluded |
| Scalability (10%) | 3 (one open connection per open tab) | 3 | excluded |
| Cost (10%) | 3 (Cloud Run instance time while connected) | 4 | excluded |
| Integration (10%) | 4 (Node API, Postgres `LISTEN`) | 5 | excluded |
| **Weighted** | **3.7** | **4.2** | excluded |

Scores are a proposal. The owner chose A on 4 Dec 2026 although B scores higher on cost and simplicity: the owner's aim is a chat feel, which only A gives. If A proves costly or fragile on Cloud Run, B is the fallback and the coach screens work with either.

## Decision

1. One endpoint, `GET /v1/coach/clients/:clientId/thread-events` (server-sent events), opened by the coach web app while a client's calendar or a workout drawer is open, closed when it is not. The API checks the same access as the other client routes (own client, or the head coach) when the connection opens and sends only that client's events.
2. The database announces each client-visible change; the API listens (Postgres `LISTEN`/`NOTIFY` from the trigger functions of migration 0031, a later migration) and forwards `message_added`, `message_removed` and `reactions_changed` with the same shapes as the phone gets. Private notes are forwarded to coaches only.
3. The stream is a convenience, never the source of truth: on every (re)connect and when an event's version skips ahead, the web app fetches the thread after the last message id it holds. A stream that cannot be kept open falls back to polling with the same call.
4. The connection stays within Cloud Run's request time limit by reconnecting before it (heartbeat and a clean close); the web app reconnects at once.

## Why

It keeps rule 1 and gives the instant feel the owner asked for. The catch-up call from CW-ADR-052 makes a dropped connection harmless.

## Rejected

- **Direct Realtime from the browser:** breaks an accepted architecture rule; would need the owner's approval and a new decision.
- **Polling only:** simple, but replies take seconds and every open drawer makes constant requests.

## Consequences

- A new API endpoint, a database notification in a later migration, and reconnect logic in the web app.
- Cloud Run settings (request timeout, minimum instances, concurrency) must allow long-lived requests; to be checked with the host setup before release.
- A test that a coach of another client receives nothing, and that a private note never reaches the phone's channel.

## Related decisions

CW-ADR-052 (the thread), CW-ADR-043 (the phone's channel), CW-ADR-022 (auth).

## Open points

- Cloud Run time limit, instances and cost with many open tabs.
- Whether the client list and the dashboard also open a stream (for unread dots), or poll the cheap count.

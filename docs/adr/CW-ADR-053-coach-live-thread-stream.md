# CW-ADR-053 · The coach web app receives thread messages live through our API (server-sent events)

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-53 in `docs/DECISIONS.md` |
| **Date** | 4 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. Option A chosen in chat on 4 Dec 2026. |
| **Scope** | How the coach web app learns of a new client message while a thread or the client list is open. API side built (migration 0032, `api/src/routes/calendar-thread-events.ts`); the web app side is not. |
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

1. One endpoint, `GET /v1/coach/clients/:clientId/thread-events` (server-sent events), opened by the coach web app while a client's calendar or a workout drawer is open, closed when it is not. The API checks the same access as the other client routes (own client, or the head coach) when the connection opens (an ordinary JSON 404 if the caller may not reach the client) and **again on every read**, so a coach who loses the client is closed within a second (`closed`).
2. **The stream carries a hint, not the message.** The event is `changed` with a counter; the web app then fetches the thread through the existing conversation route and TanStack Query (architecture rule 4: server state stays in the query cache). No message text travels on the stream.
3. **No `LISTEN`.** The coach API reaches the database through the Supabase transaction pooler (CW-ADR-024), which does not support `LISTEN`/`NOTIFY`. Instead, once a second per open stream, the API reads one row, `coach.client_thread_seq` (migration 0032): a per-client counter that rises on any comment (a private note too, which the phone's counter ignores), deletion or reaction, kept by triggers.
4. **Authentication by header.** The browser's `EventSource` cannot send the Authorization header and a token in the address would end up in logs, so the web app reads the stream with `fetch` and its normal header.
5. **Limits.** At most 5 streams per person at once (`RATE_LIMITED` after that); a stream ends itself after 4 minutes with `reconnect` (Cloud Run closes a request after its time limit) and the web app reconnects at once; a heartbeat line every 15 seconds keeps proxies open.
6. The stream is a convenience, never the source of truth: on every (re)connect and on every `changed`, the web app fetches the thread; a stream that cannot be kept open falls back to polling the same call.

## Why

It keeps rule 1 and gives the instant feel the owner asked for. The catch-up call from CW-ADR-052 makes a dropped connection harmless.

## Rejected

- **Direct Realtime from the browser:** breaks an accepted architecture rule; would need the owner's approval and a new decision.
- **Polling only:** simple, but replies take seconds and every open drawer makes constant requests.

## Consequences

- Migration 0032 (one table, two functions, two triggers), one API endpoint, and a fetch-stream hook with reconnect in the web app.
- Cost of the design: about one small indexed read per second per open stream. At ten open tabs that is ten reads a second. If it grows, a session-mode connection with `LISTEN` replaces the read without changing the endpoint.
- Cloud Run settings (request timeout, minimum instances, concurrency) must allow long-lived requests; to be checked with the host setup before release.
- Tests (`api/test/calendar-thread-events.test.ts`): another coach's client gives the same 404 as an unknown one; a private note and a deletion raise `changed`; no text appears on the stream; access lost closes it; the per-person limit.

## Related decisions

CW-ADR-052 (the thread), CW-ADR-043 (the phone's channel), CW-ADR-022 (auth).

## Open points

- Cloud Run request timeout, minimum instances and cost with many open tabs (the 4-minute end assumes the default 5-minute limit).
- Whether the client list and the dashboard also open a stream (for unread dots), or poll the cheap count.

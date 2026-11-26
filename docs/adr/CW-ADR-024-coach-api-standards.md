# CW-ADR-024 · Coach API standards: Fastify 5, TypeScript, Zod → OpenAPI, plain-SQL migrations

| | |
|---|---|
| **Status** | 🟡 Proposed (awaiting business-owner acceptance) |
| **Supersedes** | CW-ADR-014 (backend standards) |
| **Log entry** | CW-D-24 in `docs/DECISIONS.md` |
| **Date** | Nov 2026 |
| **Owner / approver** | Business owner *(approval pending)* |
| **Scope** | How the coach API (`apps/api`) is built |
| **Risk tier** | High |

## Context

CW-ADR-014 assumed an existing JavaScript API to convert and Supabase CLI migrations. The Android repository shows the real stack: Fastify 5, strict TypeScript, Node 24, `pg` through the transaction pooler, `jose` for Supabase token checks, Vitest with integration tests, and **plain numbered SQL migrations** run by a small script. It has **no OpenAPI spec** (Zod exists only in its shared package). Our API is new (CW-ADR-023), so we choose its standards, but matching the existing patterns keeps both teams' code familiar.

## Options considered

Scores are 1–5 per criterion (5 = best) using the framework weights. **Security, privacy and legal are pass/fail first.** Scores are the architect's proposal for owner review.

| Criterion (weight) | A. Fastify 5 + TypeScript; plain-SQL migrations with our own runner | B. Fastify + Supabase CLI migrations | C. Different framework (for example NestJS) + ORM migrations |
|---|---|---|---|
| Security / privacy gate | Pass | Pass, with care: the CLI manages the whole database | Pass |
| Security (20%) | 4 | 3 | 4 |
| Maintainability (20%) | 5 | 4 | 3 |
| Reliability (15%) | 4 | 3 | 3 |
| Performance (15%) | 4 | 4 | 3 |
| Scalability (10%) | 4 | 4 | 4 |
| Cost (10%) | 5 | 5 | 4 |
| Integration (10%) | 5 | 3 | 2 |
| **Weighted score** | **4.40** | **3.65** | **3.30** |

## Proposed decision

**Option A.**
- Node.js 24 (matching the Android repo), pinned in `.nvmrc` and `engines`; TypeScript `strict`.
- Fastify 5. **Every route declares its access rule** (public, signed-in, or account) and a route without one cannot be registered. Where existence must not leak (another gym's record), answer 404 as the Android API does.
- Zod validates every request; **OpenAPI is generated from the Zod schemas** and is the contract the web client is generated from.
- Database: `pg` through the Supabase transaction pooler.
- Migrations: plain numbered SQL files in `apps/api/migrations/` with a small runner and its own history table in the `coach` schema. The runner never acts on the `app` schema.
- Structured JSON logs to Cloud Logging; one error format; rate limits on sign-in, bulk assign and CSV export; every list paginated; API versioned `/v1/`; idempotency keys on bulk and retryable operations; long jobs run in the background.

## Why

- Same stack and habits as the existing API, proven in production.
- Plain SQL migrations keep our changes inside the `coach` schema and avoid a tool that manages the whole database.

## Rejected

- **B. Supabase CLI migrations:** designed to manage the whole project database, which risks touching the `app` schema owned by another repo.
- **C. Another framework and ORM:** more to learn and maintain, no benefit here.

## Consequences

- OpenAPI generation must be set up (it does not exist anywhere yet): choose the plugins with a current-docs check (Context7) before use.
- Every endpoint needs a cross-gym test (CW-ADR-025) and tests for the error paths.
- Types for database rows can be generated from the `coach` schema; decide the tool at scaffold time.

## Related decisions

CW-ADR-010, CW-ADR-014 (superseded), CW-ADR-015, CW-ADR-023, CW-ADR-025.

## Open points

- Whether to reuse the Android repo's error format (`docs/contracts/error-model.md`) or use RFC 9457 Problem Details; keeping one format across both APIs is simpler for the phone and web clients.
- Which OpenAPI plugins (verify current versions before choosing).
- Checking Node 24's support status at the time of scaffolding.

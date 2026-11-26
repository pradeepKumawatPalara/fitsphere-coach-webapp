# CW-ADR-023 · Coach API as a separate service in this repository

| | |
|---|---|
| **Status** | 🟡 Proposed (owner direction recorded; awaiting formal acceptance) |
| **Supersedes** | CW-ADR-001 (one shared API) and CW-ADR-002 (separate web repo) |
| **Log entry** | CW-D-23 in `docs/DECISIONS.md` |
| **Date** | Nov 2026 |
| **Owner / approver** | Business owner *(approval pending)* |
| **Scope** | Where the coach back-end code lives and how it relates to the existing FitSphere API |
| **Risk tier** | High |

## Context

CW-ADR-001 assumed we would extend the existing FitSphere API. After reading the Android repository (`fitsphere`, Nov 2026):

- Its API (`apps/api`) is Fastify 5 + TypeScript on Node 24, on Cloud Run, serving the phone app: sync, food and exercise lists, AI features, photo links, account deletion. **It has no coach routes and no gym concept.**
- Its own docs say the Coach application's tables live in a separate schema, `coach`, outside that repository, and that `app` tables change only through that repository's migrations.
- The Android team's deploy pipeline and release rhythm are separate from ours.

**Owner direction:** the code for the new coach API lives in **this** repository; the existing API stays where it is.

## Options considered

Scores are 1–5 per criterion (5 = best) using the framework weights. **Security, privacy and legal are pass/fail first.** Scores are the architect's proposal for owner review.

| Criterion (weight) | A. New coach API in this repo (`apps/api`) next to the web app (`apps/web`); shared database | B. Extend the existing API in the Android repo (the earlier CW-ADR-001) | C. Move the whole existing API to a new repo and add coach modules |
|---|---|---|---|
| Security / privacy gate | Pass | Pass | Pass |
| Security (20%) | 4 | 4 | 4 |
| Maintainability (20%) | 4 | 3 | 3 |
| Reliability (15%) | 4 | 2 | 2 |
| Performance (15%) | 4 | 4 | 4 |
| Scalability (10%) | 4 | 4 | 4 |
| Cost (10%) | 4 | 5 | 3 |
| Integration (10%) | 3 | 4 | 3 |
| **Weighted score** | **3.90** | **3.60** | **3.30** |

Notes: A and C score lower on integration because rules and data are shared across two codebases. B and C score lower on reliability because coach changes would be deployed through the pipeline of the live phone API. A costs a second Cloud Run service (small, free tier).

## Proposed decision

**Option A.**
- This repository holds both apps: `apps/web` (React, Vite) and `apps/api` (the coach API), plus shared packages, in an npm workspace like the Android repository.
- Two services share one Supabase database: the **existing API** (phone app, untouched) and the **coach API** (web app).
- The coach API **writes only to the `coach` schema** and **reads** the `app` tables (clients' workouts, meals, weigh-ins) it needs; it never writes to `app` (CW-ADR-025).

## Why

- The live phone API is not put at risk by coach work, and coach work is not blocked on another repo's pipeline.
- We own our schema, migrations, OpenAPI spec and release rhythm.
- Matches the Android repo's own plan of a separate `coach` schema.

## Rejected

- **B. Extend the existing API:** coach changes would ride on the phone API's deployments and need changes in a repo we do not own.
- **C. Move the whole API:** risky because the existing deploy pipeline is tied to the Android repo; no benefit for the web app.

## Consequences

- A second Cloud Run service and pipeline (CW-ADR-007); budget alerts cover it (CW-ADR-017).
- The web app's typed client is generated from **our own** OpenAPI spec, not the Android repo's (CW-ADR-024, CW-ADR-010).
- **Business rules exist in two APIs** (for example streaks and "Needs attention" inputs). Keep them in pure modules, write them down once, and add tests that compare both on the same data, so the phone and web never disagree.
- **Phone must see coach plans.** Whatever a coach plans must appear in the Android app, so the existing API needs to read or sync data from the `coach` schema. That is a change in the Android repo and must be agreed with that team (see Open points).
- `CLAUDE.md` folder structure and commands will change to the workspace layout when the project is scaffolded.
- Both APIs verify the same Supabase tokens (CW-ADR-022).

## Related decisions

CW-ADR-001 and CW-ADR-002 (superseded), CW-ADR-003, CW-ADR-004, CW-ADR-007, CW-ADR-022, CW-ADR-024, CW-ADR-025.

## Open points

- How the phone app receives coach-planned workouts, targets and messages (a change in the Android API or sync), and who builds it and when.
- Cross-team rule for any `app` change we need (for example, grants for read access): the Android repo says such changes go through its migrations on request (CW-ADR-025).
- Region: the Android API runs in Singapore (`asia-southeast1`); the Hostinger notes propose Mumbai (`asia-south1`) for the coach API. Place it near the Supabase database.
- Whether a shared package (for example the Android repo's `packages/shared` contracts) is reused or copied.

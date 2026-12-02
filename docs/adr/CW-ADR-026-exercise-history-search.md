# CW-ADR-026 · Exercise history search and metrics

| | |
|---|---|
| **Status** | 🟡 Proposed (awaiting business-owner acceptance) |
| **Log entry** | CW-D-26 in `docs/DECISIONS.md` |
| **Date** | Nov 2026 |
| **Owner / approver** | Business owner *(approval pending)* |
| **Scope** | History icon on a calendar exercise: search a client's logged exercises (close or exact match), three result tabs, per-exercise metrics. Design: screen 02c "History icon on an exercise opens search" (light and dark) |
| **Risk tier** | High (reads a client's personal workout and health data) |

## Context

The approved design (screen 02c) adds a **History icon** to each exercise in the workout drawer of the client calendar. It opens a "Search workout history & metrics" dialog over everything the client has logged:

- **Close match (default):** tolerates typos and related names, so "Dumble" finds every dumbbell exercise. Abbreviations expand (`db`, `bb`, `kb`, `rdl`, `ohp`).
- **Exact match switch:** only exercises whose name equals the typed text, ignoring case.
- **Three tabs, each with a count:** *Exercise history* (each past occurrence with its prescription and logged sets, best set highlighted), *Workouts* (workouts that contained a match) and *Metrics* (best set, estimated 1-rep max, session count and since-date, change in top weight).

The mock does the matching and the maths in the browser over hardcoded data. This is not in the MVP list in `CLAUDE.md` and has no decision yet, so it needs one before building.

Rules that apply: web app talks only to the API (CW-D-04); every request is scoped by gym and role (CW-D-25); paginate everything (`CLAUDE.md` architecture rule 5); no client personal data in logs.

## Options considered

Scores are 1–5 per criterion (5 = best) using the framework weights. **Security, privacy and legal are pass/fail first.** Scores are the architect's proposal for owner review.

| Criterion (weight) | A. Browser: fetch the client's history, match and compute in the page | B. API: Postgres search (`pg_trgm`) and metrics in SQL, paged results | C. External search service (e.g. Typesense or Algolia) |
|---|---|---|---|
| Security / privacy gate | Pass | Pass | **Fail** until a data-processing agreement and India data-residency are confirmed: it copies client health data to a third party. Excluded, not scored |
| Security (20%) | 4 | 5 | n/a |
| Maintainability (20%) | 3 | 4 | n/a |
| Reliability (15%) | 3 | 4 | n/a |
| Performance (15%) | 2 | 4 | n/a |
| Scalability (10%) | 1 | 4 | n/a |
| Cost (10%) | 5 | 5 | n/a |
| Integration (10%) | 3 | 4 | n/a |
| **Weighted score** | **3.05** | **4.30** | **Excluded** |

Why A scores low: a long-time client can have thousands of logged sets, so the page would download all of them to search them. That breaks the "paginate everything" rule and puts matching and 1RM rules in the browser, where they can drift from the Android app.

## Proposed decision

1. **Search and metrics are API endpoints**, not browser logic. The web app sends the query, the exact-match flag, the tab and a page cursor; it receives paged results. Types come from the generated OpenAPI client.
2. **Close match runs in Postgres** using `pg_trgm` (trigram similarity) plus a small **synonym table** (`db`→dumbbell, `bb`→barbell, `kb`→kettlebell, `rdl`→romanian deadlift, `ohp`→overhead press) kept in the `coach` schema. Every query word must match a word in the exercise name. A spike must show "dumble" returns every dumbbell exercise before this is accepted.
3. **Exact match** is a case-insensitive full-name comparison.
4. **Scope:** one client at a time, inside the caller's gym, and only for a client the caller may see (admin: the whole gym; coach: own clients), enforced by the checks and RLS from CW-D-25. Results are newest first.
5. **Metrics are computed on the server**, using the Epley estimate for 1-rep max (weight × (1 + reps ÷ 30)); best set is the set with the highest estimate; top-weight change is latest session minus first session. The web app only displays them.
6. **Tabs:** one endpoint per tab (exercise history, workouts, metrics), each paged, so a tab loads only when opened. Query keys: `['exercise-history', clientId, { q, exact, tab }]`.
7. **Search text is not logged** by the API or the web app, since a client's exercise names can reveal health information.
8. **UI:** built from shadcn Dialog, Tabs and Switch. Each result list handles loading, empty ("No matches for …", with a tip to turn off Exact match) and error states. Keyboard operable, with labelled controls; the best set is marked with text as well as colour.

## Why

- One source of truth for matching and 1RM, shared if the Android app later shows the same history.
- Searching in the database keeps data small on the wire and the page fast for long histories.
- Stays inside the existing stack and rules (CW-D-04, CW-D-10, CW-D-25); no new vendor and no new dependency in the web app.

## Rejected

- **A. Browser-side matching and maths:** downloads whole histories, breaks pagination, duplicates business rules in the client.
- **C. External search service:** copies personal health data to a third party and adds a cost and a vendor for a small data set.
- **Exact-only search:** the approved design makes close match the default, because coaches mistype exercise names.

## Consequences

- New API routes (3) with access rules, Zod schemas, OpenAPI entries, and cross-gym and cross-coach tests.
- A migration enabling `pg_trgm` in the Supabase database, plus a trigram index on exercise names and the synonym table. Needs checking that the extension is allowed for our database role.
- Depends on the API being able to read clients' logged workouts in `app` (the open "Read access to `app` tables" point in CW-ADR-025).
- Web: `src/features/calendar/` (history icon and dialog) or `src/features/workouts/`, with MSW-backed tests and an axe check; a Playwright test for "open history, search, toggle Exact match, switch tabs".

## Related decisions

CW-ADR-004, CW-ADR-009 (calendar), CW-ADR-010 (data layer), CW-ADR-019 (MVP scope: this adds to it), CW-ADR-021 (calendar inside each client), CW-ADR-024, CW-ADR-025.

## Open points

**Built 2 Dec 2026 on the user's request (D07.4), still 🟡 Proposed.** What was built differs from the proposal above in these ways, each to be confirmed with the business owner:

- **Matching is in the API code, not `pg_trgm`.** The phone stores a workout's exercises as JSON in `app.workouts`, so a trigram index would need a new table or extension first. The API reads the client's latest 1000 logged workouts and applies the board's own rule: every typed word must be inside a word of the name or within 1 typo (2 for words of 6 letters or more). The abbreviations listed above are expanded. Matching and maths are still on the server (decision 1 holds).
- **One endpoint for the three tabs:** `GET /v1/coach/clients/:clientId/exercise-history?q&exact&tab&limit&offset`. It returns the counts of all three tabs, which the board shows at once, and one page (offset-based) of the tab asked for.
- **No prescription line or exercise letter** on a result. These come from the plan, and the phone does not yet send which plan item a logged workout came from (same open point as D07.1). The workout title comes from the calendar workout of the same day, paired as in the D07.1 results route.
- **Metrics use weight × reps sets only.** Timed and bodyweight-only sets are listed but give no best set or 1-rep max (shown as "–").
- **Not built:** the Playwright test and the blank-search entry point (see "Entry points" below).

- **Is this in the MVP?** It is not listed in `CLAUDE.md` or CW-D-19. The business owner must confirm it is in scope, or defer it.
- **Epley for 1-rep max:** confirm the formula and that metrics are shown at all (the formula is unreliable above about 10 reps).
- **Synonym list:** confirm the starting list and who maintains it.
- **Units and exercise types:** the mock is kg × reps only. What to show for bodyweight, timed and distance exercises?
- **Date range and retention:** all-time history or a limit, and what is shown after a client changes coach or leaves the gym (CW-ADR-025 open point).
- **Entry points:** the design shows the History icon on an exercise and a blank-search entry; confirm where the blank entry sits.
- **Close-match rules:** whether the spike's trigram threshold is acceptable, or the edit-distance rule in the mock (1 typo for short words, 2 for longer) must be matched exactly.

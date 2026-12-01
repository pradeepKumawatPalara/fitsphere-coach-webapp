# Spec · D02 Database, design system, shell

| | |
|---|---|
| **Status** | 🟡 Draft, as built on 1 Dec 2026. D02.1 Done, D02.2 to D02.5 In progress in the sheet. |
| **Decisions** | CW-ADR-025 (schema, tenancy, assignment), CW-ADR-028 (own client link, read views), CW-ADR-008 (Tailwind + shadcn), CW-ADR-018 (designs as artifacts). All Proposed except where the log says otherwise. |
| **Risk tier** | High (tenancy and personal data) |

## Tasks

| ID | Task | Built here |
|---|---|---|
| D02.1 | Database design v1 | `docs/data-model.md`, `api/scripts/erd.mjs`, `api/test/migrations.test.mjs` |
| D02.2 | Tables in schema `coach` | `api/migrations/0001` to `0017` |
| D02.3 | Tokens (light and dark), Manrope, theme, base components | `src/styles/index.css`, `src/features/dev/ui-gallery.tsx`, `src/styles/contrast.test.ts` |
| D02.4 | App shell, routes, typed API client, states | `src/components/app-shell.tsx`, `src/routes/_app.tsx`, `src/components/notifications-panel.tsx` |
| D02.5 | Feature board | `docs/FEATURE_BOARD.md` |

## Database
- Schema `coach`, plain-SQL migrations, RLS under a restricted role, every table scoped by `gym_id`.
- The coach API never writes the client app's `app` schema; coach tables point at the client's `app.users` row. Read-only views over `app`.
- Migrations: 0001 schema and roles, 0002 gym and people, 0003 clients and library, 0004 workouts, programs, calendar, 0005 plans, habits, operations, 0006 RLS, grants, triggers, 0007 read views, 0008 reference seed, 0009 account lookup functions, 0010 member profiles and invites, 0011 client names view, 0012 to 0017 (see D04 and D05).
- Tables for workouts, programs, calendar, plans and habits exist; no API or screen uses them yet.

## Design system and shell
- Style A tokens, light and dark, Manrope, theme setting; modal, drawer, menu, toast with undo. Contrast test and axe on the UI gallery.
- Sidebar (gym switcher, tabs with counts, Library, notifications bell, profile), routes for Dashboard, Clients, Programs, Coaches, Library (three pages), Settings.
- Every screen: loading skeleton, empty and error state. Same layout at every desktop and tablet width, `rem` sizes.

## Gaps
- Dashboard, Programs and Library pages are placeholders.
- Typed API client is hand-built in `src/lib/api.ts`; CLAUDE.md asks for one generated from OpenAPI.

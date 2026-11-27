# FitSphere Coach API: database

Plain-SQL migrations for schema `coach` (and the read views in `coach_read`). Decisions: `CW-ADR-025`, `CW-ADR-028`. The full table list for review is `docs/DATABASE_TABLES_FOR_REVIEW.md`.

## Test (safe, touches no real database)

```
cd api
npm install
npm test
```

The test applies every migration to an in-memory Postgres on top of a stub `app` schema (`test/app-stub.sql`) and checks the rules the design depends on: cascades, one head coach, one active coach per client, no overlapping plans, gym isolation for the API role, an append-only audit log.

## Apply to Supabase (the shared project)

1. Copy `.env.example` to `.env` in this folder and fill in `DATABASE_URL` (the Session pooler string, port 5432). `.env` is ignored by git.
2. See what would run, changing nothing:
   ```
   npm run migrate:status
   ```
3. Apply:
   ```
   npm run migrate
   ```

Each file runs in its own transaction and is recorded, with a checksum, in `coach.schema_migrations`. A file edited after it was applied is refused: add a new file instead. The migrations create only the schemas `coach` and `coach_read`, the extension `btree_gist` and the role `coach_api`. They do not change any `app` table.

The shared database is also used by the client app's beta, so apply when the owner says so, and check that `app.users` and the `app` tables the views read already exist there.

## After applying

`coach_api` has no login. Give it one outside the repository (Supabase SQL editor): `alter role coach_api login password '...'`, and keep that password in the secret store, never in a file.

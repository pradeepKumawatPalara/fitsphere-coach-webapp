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

`coach_api` has no login. Give it one outside the repository (Supabase SQL editor): `alter role coach_api login password '...'`, and keep that password in the secret store, never in a file. Put the role's connection string in `.env` as `COACH_DATABASE_URL`.

## Run the API

```
cd api
npm run dev        # reads api/.env, listens on PORT (default 3100)
npm run typecheck
npm test
```

Routes (all JSON, `Authorization: Bearer <Supabase access token>`):

| Route | Who | What |
|---|---|---|
| `GET /health` | anyone | liveness |
| `POST /v1/coach/account` | signed in | creates the FitSphere account through the client API (18+ confirmation) |
| `GET /v1/coach/me` | has an account | the person and their team (or no team yet) |
| `POST /v1/coach/team` | has an account | creates a team; the person becomes head coach |
| `GET /v1/coach/team` | team member | the person's team |
| `GET /v1/coach/coaches` | head coach | the people in the team, with names and emails |
| `GET` / `PATCH /v1/coach/settings` | has an account | the person's name, photo, theme, weight unit and time zone |
| `POST /v1/coach/settings/photo-upload` | has an account | a signed link to send a JPEG (up to 1 MB) straight to storage |
| `GET /v1/coach/summary` | team member | the numbers on the menu (clients, coaches, programs, unread notifications) |
| `GET /v1/coach/notifications`, `POST .../read-all` | team member | the bell |
| `POST /v1/coach/invitations` | head coach | invite a coach by email (20 a day, valid 7 days) |
| `GET /v1/coach/invitations` | head coach | pending and expired invitations |
| `POST /v1/coach/invitations/:id/resend`, `.../cancel` | head coach | a new link, or withdraw it |
| `GET /v1/coach/invitations/mine` | has an account | invitations addressed to the person's email (the in-app pending invite) |
| `POST /v1/coach/invitations/accept` | has an account | join the team, by the email link (`token`) or from the in-app list (`invitationId`) |

A route with no access setting needs a team membership (it fails closed). Errors are `{ "error": { "code", "message" } }`.

## Supabase Auth settings the web app needs

- **Leave the email templates alone.** They are shared with the client app, which uses the link in them. The web app uses the same link: it brings the person back to `/verified` (sign-up) or `/reset` (password reset) with a one-time code, which the web app swaps for a session (PKCE).
- **Redirect URLs** (Authentication > URL Configuration): add the web app's address with `/**`, for example `http://localhost:5173/**` and the production address. Without it Supabase sends the link to its Site URL, which is the client app's.
- Confirm email: on.
- Password: at least 10 characters (the web app also requires a letter and a number).
- The link works only in the browser the person signed up in (PKCE). Opened elsewhere, the person sees "This link did not work" and can log in, since their email is already confirmed.

## Invitation emails

A head coach's invitation sends an email through [Resend](https://resend.com) when `RESEND_API_KEY` and `EMAIL_FROM` are set. Without them, or if sending fails, the invitation is still created and the head coach is shown the link to copy and send themselves. The link works once, only for the invited email address, and expires after 7 days. The email text is in `src/email.ts`. Sign-up and password-reset emails are Supabase Auth's and are not touched.

## The data model

`npm run erd` regenerates `docs/data-model.md` (ERD, user-deletion rules) from the migrations.

# Spec · D03 Auth, team, coach invites

| | |
|---|---|
| **Status** | 🟡 Draft, as built on 1 Dec 2026. D03.1 Done, D03.2 to D03.5 To do in the sheet (built, owner tests pending). |
| **Decisions** | CW-ADR-022 (auth provider), CW-ADR-020 (roles), CW-ADR-028, CW-ADR-031 (invitation preview and invite-led sign-up). Roles (CW-D-20) are still Proposed. |
| **Rules** | CLAUDE.md rule 10: no email is sent; the API returns the link. |
| **Risk tier** | High |

## D03.1 Auth API
- Supabase JWT verified; access levels `public`, `account`, `member`, `head_coach` per route; error codes; rate limits; safe logs (`api/src/auth.ts`, `api/src/app.ts`).
- `GET /v1/coach/me` returns account and membership.

## D03.2 Sign-in screens
- Sign up (18+, terms), email confirmation, log in, forgot and reset password, log out, all error states (`src/features/auth/`).

## D03.3 Team and role-based UI
- `POST /v1/coach/account` and `POST /v1/coach/team`: name your team, the user becomes head coach. `GET /v1/coach/team`.
- UI hides what the role cannot use; the API is the real check.

## D03.4 Settings
- Name, photo, theme, units, time zone, password. `GET` and `PATCH /v1/coach/settings`, `POST …/settings/photo-upload` (30 and 10 a minute).
- **Parked:** photo upload needs R2 CORS, which cannot be set yet.

## D03.5 Coach invites
- Head coach only: `POST` and `GET /v1/coach/invitations`, `…/:id/resend`, `…/:id/cancel`. 7-day expiry, 20 a day.
- Person invited: `GET …/mine`, public `GET …/preview?token=` (gym name, invited name, email, role, only for a pending invitation; 30 a minute), `POST …/accept` (email must match).
- The link opens sign-up with the email locked and no role choice. Sign-up cannot create a gym from an invitation.
- No email goes out; the notice with a Copy button shows the link (`invite-link-notice.tsx`).

## Tests
`api/test/api.test.ts`, `settings.test.ts`, `invitations.test.ts`, `config.test.ts`; web `auth-pages.test.tsx`, `auth-service.test.ts`, `schemas.test.ts`, `settings-page.test.tsx`, `accept-invite.test.tsx`; `e2e/login.spec.ts`.

## Gaps
- No acceptance criteria written for D03 (REQ-009).
- Anyone calling the sign-up service directly can still make an account with any email; the accept-time email check is the real lock (CW-ADR-031).

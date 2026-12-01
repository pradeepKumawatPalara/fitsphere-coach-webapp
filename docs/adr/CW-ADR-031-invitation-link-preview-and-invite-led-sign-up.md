# CW-ADR-031 · Invitation link preview and invitation-led sign-up

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-31 in `docs/DECISIONS.md` |
| **Date** | 30 Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | Task D03.5 (coach invites): what a person sees when they open a coach invitation link before they have an account. Changes one public API route and the sign-up screen. Client invitations (D04.3) are not touched. |
| **Risk tier** | High (a public route that returns an email address; the path by which a person gains access to a gym) |

## Context

Three problems were found when testing the coach invitation link:

1. **Any email can sign up.** The link sends a signed-out visitor to the normal sign-up form, where the email is free text. The API refuses the acceptance at the end if the email differs from the invitation (`/v1/coach/invitations/accept`), but the person has by then created an account that can never join.
2. **The role is chosen by the invited person.** The normal sign-up form asks "Head coach or Coach". An invitation already stores its role (`coach`), so the invited person should not be asked, and must never be able to create a gym from an invitation link.
3. **The link opens the log-in screen**, not create-account, although most invited people are new.

The sign-up screen has no way to know what an invitation says, because the only routes that read it need a signed-in account. A "6-character invite code" shown on the board was never backed by the API and was removed (no ADR needed: it was never decided).

## Options considered

Security, privacy and legal are pass/fail first. A failed option is excluded, not scored. Scores are 1–5 (5 = best), a proposal for the owner to review.

| Criterion (weight) | A. Public preview route by token (proposed) | B. Put the email and role in the link itself | C. Leave as is, rely on the accept-time check |
|---|---|---|---|
| Security / privacy gate | Pass: token is secret and was sent only to that email; the route is rate limited and gives one generic answer for any bad token | **Fail**: an email address in a URL ends up in browser history, logs and referrers; a link can be edited | Pass |
| Security (20%) | 4 | excluded | 5 |
| Maintainability (20%) | 4 | excluded | 5 |
| Reliability (15%) | 4 | excluded | 3 (a wrong-email person ends with an unusable account) |
| Performance (15%) | 4 | excluded | 5 |
| Scalability (10%) | 4 | excluded | 5 |
| Cost (10%) | 4 | excluded | 5 |
| Integration (10%) | 5 (the screen reads the invitation, nothing else changes) | excluded | 2 (problems 1 to 3 stay) |
| **Weighted** | **4.1** | excluded | **4.2** |

C scores marginally higher only because it does nothing; it does not fix any of the three problems, so A is proposed. Architect note: A adds one public route that returns an email address; if the owner prefers not to expose that, the fallback is to show the invited name and gym but let the person type the email, and rely on the accept-time check.

## Decision

1. **A public route `GET /v1/coach/invitations/preview?token=…`** (access `public`, 30 requests a minute per address on top of the global limit). It reads the invitation with the existing `coach.invitation_by_token` function (no new SQL, no migration) and returns `{ gymName, invitedName, email, role }` only when the invitation is pending and not expired. An unknown, used or cancelled token answers `INVITE_INVALID`, and an expired one `INVITE_EXPIRED`, the same codes the accept route uses. The route never returns the token, the invitation id, the gym id or who invited.
2. **The sign-up screen is invitation-led when it has a valid invitation.** The invitation link redirects a signed-out visitor to `/signup?invite=<token>` instead of `/login`. The screen calls the preview route, then: fills the email and locks it; hides the Head coach / Coach choice and the gym name field; shows "You are joining {gym} as a coach"; and keeps a small "Already have an account? Sign in" link, because the link cannot tell whether the email already has an account (checking would reveal who has accounts).
3. **The accept-time email check stays as the real lock.** The preview only stops an honest person making a mistake. Someone who calls the sign-up service directly can still create an account with any email, and the API still refuses to let it accept. Supabase's email confirmation proves the person owns the address.
4. **No change to how acceptance works**, to the token (still 20 to 100 characters, hashed in the database), or to emails (CLAUDE.md rule 10).

## Why

The invitation already holds everything the screen needs. Reading it before sign-up removes the wrong-email account, the role choice and the extra log-in step, without a new table, a new token or a new email.

## Rejected

An invite code typed by the person (never existed in the API, and the long link already is the secret); the email and role inside the URL (option B); asking the API whether the email already has an account to choose between sign-in and sign-up (account probing).

## Consequences

- One new public route to monitor and rate limit. Anyone holding a valid link learns the invited email, name and gym name; they already received the link at that address.
- The link is still remembered in the browser tab to join after confirmation. The confirmation email often opens a new tab, which loses it; the welcome page's "invitations waiting for you" list (matched by the account's email) then joins them.
- The normal sign-up form (no invitation) is unchanged and still offers Head coach / Coach.
- Tests: API (valid, expired, used, cancelled, unknown token, no token leakage in the answer, rate limit) and web (locked email, no role choice, redirect to sign-up).

## Related decisions

CW-D-20 (roles, still Proposed), CW-D-22 (auth provider), CW-D-25 (tenancy), CW-D-30 (client invitations), rule 10 in CLAUDE.md.

## Open points

- Whether the preview should also show who invited ("Rahul Mehra invited you"). Left out so a leaked link reveals as little as possible.
- Whether a person who already has an account should be recognised after sign-in and sent straight to accept (today they use "Sign in" and the remembered link).

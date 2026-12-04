# CW-ADR-055 · The web app is hosted on Firebase Hosting (instead of Hostinger)

| | |
|---|---|
| **Status** | 🟡 Accepted|
| **Log entry** | CW-D-55 in `docs/DECISIONS.md` |
| **Date** | 4 Dec 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)*. The developer said in chat on 4 Dec 2026 that Firebase is approved; the owner's name and the date must be written here before the status becomes Accepted. |
| **Scope** | Where the static web app (`dist/`) is served from. Supersedes the web-hosting half of CW-ADR-007 (Hostinger). The API stays on Google Cloud Run (the other half of CW-ADR-007). |
| **Risk tier** | Medium (static files only; no personal data is stored on the host) |

## Context

CW-ADR-007 puts the static web app on Hostinger and the API on Google Cloud Run. The API is now deployed on Cloud Run in Mumbai (`asia-south1`, service `fitsphere-coach-api`). The owner wants the web app under the same Google account as the API, with a faster CDN and deploys from GitHub Actions.

## Options considered

| Criterion (weight) | A. Firebase Hosting (proposed) | B. Hostinger (CW-ADR-007) | C. Railway |
|---|---|---|---|
| Security (20%) | 5 (HTTPS, headers in `firebase.json`) | 4 (headers in `.htaccess`) | 4 |
| Maintainability (20%) | 5 (one Google account, CLI deploy) | 4 | 3 (own server config) |
| Reliability (15%) | 5 | 4 | 4 |
| Performance (15%) | 5 (global CDN with Indian edges) | 3 (single host) | 3 |
| Scalability (10%) | 5 | 3 | 4 |
| Cost (10%) | 5 (free tier covers a static app) | 4 (plan already paid) | 3 |
| Integration (10%) | 5 (same Google Cloud project as the API) | 3 | 3 |
| **Weighted** | **5.0** | **3.7** | **3.4** |

Scores are a proposal for the owner to review.

## Decision

Host the built web app (`dist/`) on **Firebase Hosting**, configured in `firebase.json`:

- every path that is not a file goes to `/index.html` (TanStack Router deep links);
- `/assets/**` cached for 1 year (`immutable`); `index.html` never cached;
- HSTS, `nosniff`, Referrer-Policy and X-Frame-Options, and a CSP whose `connect-src` allows our Cloud Run API, Supabase Auth and R2.

The web app still talks only to our Node.js API for data (architecture rule 1). It signs in through Supabase Auth, as before. The API stays on Cloud Run. Supabase stays the database. Deploys go through GitHub Actions with the credentials in GitHub secrets.

## Why

Same Google Cloud project as the API, a faster CDN, simple rollbacks and preview channels, and no change to the API.

## Rejected

- **Stay on Hostinger:** works, but a single host and a separate account.
- **Railway:** no India region, and the static headers and fallback would have to be rebuilt in a server config.
- **Firebase Functions or Firestore:** not needed. The API stays on Cloud Run and the data stays in Supabase.

## Consequences

- `firebase.json` is added; `public/.htaccess` is no longer used by the live site (kept until Hostinger is switched off).
- The API's `CORS_ORIGIN` must be the Firebase web address, and Supabase Auth redirect/site URLs must list it.
- The CSP must be kept in step with the API and Supabase addresses.
- `CLAUDE.md` ("Hosting and deploy") still describes Hostinger and must be updated once this is Accepted.
- A GitHub Actions workflow deploys with `firebase deploy --only hosting`.

## Related decisions

CW-ADR-007 (hosting and CI/CD; web-hosting half superseded once this is Accepted), CW-ADR-001 (shared Node.js API).

## Open points

- The owner's name and approval date.
- The final web address (default `<project>.web.app`, or a custom domain such as `coach.appbaytech.com`).
- Whether Hostinger is switched off after cut-over.

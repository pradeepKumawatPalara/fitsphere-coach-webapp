# CW-ADR-027 · Media: private bucket and presigned links, same flow as the client app

| | |
|---|---|
| **Status** | 🟡 Proposed |
| **Log entry** | CW-D-27 in `docs/DECISIONS.md` |
| **Supersedes** | Proposes to supersede CW-ADR-013 (stays ✅ Accepted until the owner approves this one) |
| **Date** | Nov 2026 |
| **Owner / approver** | Business owner *(name and approval date to be filled in)* |
| **Scope** | How the web app uploads and views images; config the web app needs |
| **Risk tier** | High (client meal and profile photos are personal data) |

## Context

The Android client app already uploads photos with **presigned links**: it asks the API for signed PUT links (API checks sign-in, own data, size ≤ 1 MB per file, total quota), sends the bytes straight to Cloudflare R2, and views photos through read links that last 5 minutes. The bucket (`fitsphere-photos`) is private, the R2 keys stay on the server, and content type and size are part of the signature.

CW-ADR-013 already uses presigned uploads and a private bucket for user uploads, but it also assumes a **public bucket with a custom domain** (`VITE_MEDIA_PUBLIC_URL`) and **Cloudflare Images** resizing. Both apps use the same API and bucket, so two different media paths would mean two sets of rules to secure and test.

## Options considered

Security, privacy and legal are pass/fail first. Scores are 1–5 (5 = best), a proposal for the owner to review. Differences between B and C are within the margin of scoring error.

| Criterion (weight) | A. CW-ADR-013 as written (public + private buckets, Cloudflare Images) | B. Client-app flow for all media (private bucket, presigned PUT and GET) | C. B for user media, public bucket only for exercise thumbnails |
|---|---|---|---|
| Security / privacy gate | Pass | Pass | Pass (public bucket holds no user data) |
| Security (20%) | 4 | 5 | 5 |
| Maintainability (20%) | 3 | 5 | 4 |
| Reliability (15%) | 4 | 4 | 4 |
| Performance (15%) | 5 | 3 | 4 |
| Scalability (10%) | 5 | 4 | 5 |
| Cost (10%) | 4 | 4 | 5 |
| Integration (10%) | 2 | 5 | 4 |
| **Weighted score** | **3.85** | **4.35** | **4.40** |

## Decision (proposed)

- **User media** (client meal and profile photos, coach and client uploads in calendar threads) uses the **same flow as the client app**: the web app asks the API for presigned PUT links, uploads straight to R2 with `Content-Type: image/jpeg`, and views images through short-lived read links fetched from the API. The bucket stays private.
- **R2 keys never reach the browser.** They stay in the API's server-side settings (`STORAGE_*`).
- **The web app needs no media domain setting.** `VITE_MEDIA_PUBLIC_URL` is removed from `.env.example`.
- Read links expire after 5 minutes: fetch them on demand with TanStack Query and never store them.
- Exercise demo videos stay external links (YouTube unlisted or Vimeo), unchanged from CW-ADR-013.

## Why

- One mechanism for both apps: one set of limits, one place to test.
- Per-user and per-gym authorization on every upload and view link, which a public domain cannot give.
- Keys stay server-side; the image bytes never pass through Cloud Run.

## Rejected

- **A. CW-ADR-013 as written:** two buckets and a second delivery path for the same apps; Cloudflare Images adds a service the client app does not use.
- **Browser holds R2 keys:** anyone could extract them and read or write any user's photos.
- **Phone or browser → API → R2:** the API would stream every photo (memory, bandwidth, request time).

## Consequences

- Web hooks `useMediaUpload` and `useMediaUrl` call the API's media endpoints; their types come from the generated API client.
- CSP (`public/.htaccess`) must allow the R2 endpoint host in `connect-src` (PUT) and `img-src` (view), and R2 CORS must allow PUT and GET from the web app's domain.
- Max 1 MB per file and the total quota are enforced by the API, so the web app must resize or compress large photos before upload.
- `CLAUDE.md` still names `VITE_R2_PUBLIC_URL`; it needs updating if this is accepted.
- The media endpoints live in the Android repo's API today; whether they move or are reused by the coach API depends on CW-ADR-023.

## Related decisions

CW-ADR-004, CW-ADR-005, CW-ADR-007, CW-ADR-013, CW-ADR-017, CW-ADR-023.

## Open points

- **Exercise thumbnails:** serve them with the same read links (option B), or keep a public bucket for them (option C)? Only the exercise library is affected.
- Cloudflare Images resizing: keep for thumbnails, or drop and use the client app's pre-made thumbnail file?
- Whether the web app may upload larger files than 1 MB (calendar attachments) and the matching API limits.
- Malware scanning and stripping EXIF location data (carried over from CW-ADR-013).

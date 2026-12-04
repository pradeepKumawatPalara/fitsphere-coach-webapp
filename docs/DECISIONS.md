# decision.md — FitSphere Coach Web App

A log of the architecture and technology decisions for the FitSphere Coach web app: what was decided, why, and what was rejected. Add a new entry whenever a decision is made or changed; don't delete old ones — mark them **Superseded** and link the replacement.

**Status values:** ✅ Accepted · 🟡 Proposed (needs confirmation) · ❓ Open · ⛔ Superseded

Related docs: `CLAUDE.md` (rules for Claude Code), `docs/FITSPHERE_COACH_WEBAPP.md` (requirements), [UI/UX design](https://claude.ai/artifact/S1BBcDkWgLnqPnNPLjfqsH?sk=8sowdQAFUHY3z5iDAv7WuA#page-dcb81aee8d83).

---

## Summary

| # | Decision | Status | Date |
|---|---|---|---|
| [CW-D-01](adr/CW-ADR-001-shared-nodejs-api.md) | One shared Node.js API for the web app and the Android app | ⛔ Superseded by CW-D-23 | Nov 2026 |
| [CW-D-02](adr/CW-ADR-002-separate-web-repo.md) | Separate repo for the coach web app | ⛔ Superseded by CW-D-23 | Nov 2026 |
| [CW-D-03](adr/CW-ADR-003-supabase-postgres-database.md) | Supabase Postgres as the database; reuse existing tables | ✅ Accepted | Nov 2026 |
| [CW-D-04](adr/CW-ADR-004-web-app-talks-only-to-api.md) | Web app talks only to the API, never directly to Supabase | ✅ Accepted | Nov 2026 |
| [CW-D-05](adr/CW-ADR-005-multi-tenancy-gym-id.md) | Multi-tenancy by `gym_id`, enforced in the API and by RLS | ⛔ Superseded by CW-D-25 | Nov 2026 |
| [CW-D-06](adr/CW-ADR-006-frontend-react-vite-typescript.md) | Frontend: React + Vite + TypeScript (static) — "Stack 1" | ✅ Accepted | Nov 2026 |
| [CW-D-07](adr/CW-ADR-007-hosting-and-cicd.md) | Hosting: Hostinger (web) + Google Cloud Run (API) | ✅ Accepted | Nov 2026 |
| [CW-D-08](adr/CW-ADR-008-ui-tailwind-shadcn.md) | UI: Tailwind CSS v4 + shadcn/ui + Lucide + shadcn Charts | ✅ Accepted | Nov 2026 |
| [CW-D-09](adr/CW-ADR-009-calendar-fullcalendar-dndkit.md) | Calendar: FullCalendar Standard + dnd-kit | ✅ Accepted | Nov 2026 |
| [CW-D-10](adr/CW-ADR-010-frontend-data-layer.md) | Data layer: TanStack Router / Query / Table + React Hook Form + Zod | ✅ Accepted | Nov 2026 |
| [CW-D-11](adr/CW-ADR-011-server-side-tables.md) | Tables: server-side sort/filter/paging in Supabase, shown with TanStack Table | ✅ Accepted | Nov 2026 |
| [CW-D-12](adr/CW-ADR-012-csv-export.md) | CSV export: browser for selected rows, server for full export | ✅ Accepted | Nov 2026 |
| [CW-D-13](adr/CW-ADR-013-media-storage.md) | Media: images on Cloudflare R2 (+ Cloudflare Images for resizing), exercise videos as external links | ✅ Accepted (updated) | Nov 2026 |
| [CW-D-14](adr/CW-ADR-014-backend-standards.md) | Backend standards: TypeScript, Zod, OpenAPI, Supabase CLI migrations | ⛔ Superseded by CW-D-24 | Nov 2026 |
| [CW-D-15](adr/CW-ADR-015-testing-and-quality.md) | Testing and quality tooling | ✅ Accepted | Nov 2026 |
| [CW-D-16](adr/CW-ADR-016-ai-assisted-development-claude-code.md) | AI-assisted development with Claude Code | ✅ Accepted | Nov 2026 |
| [CW-D-17](adr/CW-ADR-017-cost-plan.md) | Cost plan: free tiers while building, Supabase Pro at go-live | ✅ Accepted | Nov 2026 |
| [CW-D-18](adr/CW-ADR-018-designs-as-claude-artifacts.md) | Designs delivered as Claude artifacts (not Canva) | ✅ Accepted | Nov 2026 |
| [CW-D-19](adr/CW-ADR-019-mvp-scope.md) | MVP scope and what's left out | ✅ Accepted | Nov 2026 |
| [CW-D-20](adr/CW-ADR-020-roles-admin-and-coach.md) | Roles: Admin and Coach | 🟡 Proposed | Nov 2026 |
| [CW-D-21](adr/CW-ADR-021-calendar-inside-each-client.md) | Calendar lives inside each client (not a top-level tab) | 🟡 Proposed | Nov 2026 |
| [CW-D-22](adr/CW-ADR-022-auth-provider.md) | Auth provider: Supabase Auth, same as the Android app | 🟡 Proposed | Nov 2026 |
| [CW-D-23](adr/CW-ADR-023-coach-api-in-this-repo.md) | Coach API as a separate service in this repo; existing API stays in the Android repo | 🟡 Proposed | Nov 2026 |
| [CW-D-24](adr/CW-ADR-024-coach-api-standards.md) | Coach API standards: Fastify 5, TypeScript, Zod → OpenAPI, plain-SQL migrations | 🟡 Proposed | Nov 2026 |
| [CW-D-25](adr/CW-ADR-025-coach-schema-tenancy-and-assignment.md) | Coach schema, gym tenancy (RLS under a restricted role) and own client-assignment table | 🟡 Proposed | Nov 2026 |
| [CW-D-26](adr/CW-ADR-026-exercise-history-search.md) | Exercise history search and metrics: API-side close/exact match, three result tabs | 🟡 Proposed | Nov 2026 |
| [CW-D-27](adr/CW-ADR-027-media-presigned-links.md) | Media: private bucket and presigned links, same flow as the client app (proposes to supersede CW-D-13) | 🟡 Proposed | Nov 2026 |
| [CW-D-28](adr/CW-ADR-028-own-client-link-and-read-views.md) | Own client link in schema coach, shared user identity, read-only views over app | 🟡 Proposed | Nov 2026 |
| [CW-D-29](adr/CW-ADR-029-compliance-streak-touchpoint-formulas.md) | Compliance %, streak, touchpoint and next-due formulas (task D04.1), drafted for owner approval | 🟡 Proposed | Nov 2026 |
| [CW-D-30](adr/CW-ADR-030-client-invitations-and-simulated-accept.md) | Client invitations, the accept function and the dev-only simulated accept (task D04.3) | 🟡 Proposed | Nov 2026 |
| [CW-D-31](adr/CW-ADR-031-invitation-link-preview-and-invite-led-sign-up.md) | Coach invitation link preview (public route) and invitation-led sign-up: locked email, role from the invitation, land on create account (task D03.5) | 🟡 Proposed | Nov 2026 |
| [CW-D-32](adr/CW-ADR-032-client-details-on-invitation.md) | Client details the coach can fill when adding a client: kept on the invitation, coach-owned ones applied on accept, the rest offered to the client app (task D04.3) | 🟡 Proposed | Nov 2026 |
| [CW-D-33](adr/CW-ADR-033-add-client-directly.md) | Add a client directly: active at once, joins the app on first login, one active client per email per gym; partly replaces CW-D-30 and CW-D-32 (task D04.3) | 🟡 Proposed | Nov 2026 |
| [CW-D-34](adr/CW-ADR-034-client-tags-archive-export.md) | Client tags (gym-wide), archive and restore, CSV export column picker and audit row (task D05.1) | 🟡 Proposed | Nov 2026 |
| [CW-D-35](adr/CW-ADR-035-client-page-and-private-notes.md) | Client page (black header, tabs, Profile and settings) and private coach notes with pin (task D05.2) | 🟡 Proposed | Nov 2026 |
| [CW-D-36](adr/CW-ADR-036-programs.md) | Programs: Standard and Live, owner or head coach edits, every program in a gym and assignable (no templates, no copying), program edits sync to clients' future unedited days (tasks D08.3, D08.4, D09.1) | 🟡 Proposed | Dec 2026 |
| [CW-D-37](adr/CW-ADR-037-workouts-publish-and-sync.md) | Workouts: real exercises only, free-text movement pattern per gym, Publish with held changes, soft deletes, per-client plan version, `coach_client` read views for the client app (Programs slice P2) | 🟡 Proposed | Dec 2026 |
| [CW-D-38](adr/CW-ADR-038-assign-and-sync.md) | Assign programs (published at once, Replace or Keep both); program edits sent by Publish changes to future, not done, not hand-changed days; Remove keeps the past (Programs slice P4) | 🟡 Proposed | Dec 2026 |
| [CW-D-39](adr/CW-ADR-039-needs-attention-alert-rules-and-snooze.md) | Needs-attention alert rules (CQ-31), snooze and the "Showing" switcher (task D09.2); rules approved by the product owner as relayed by the user | 🟡 Proposed | Dec 2026 |
| [CW-D-40](adr/CW-ADR-040-client-workouts-read-function.md) | The client app reads coach plans only through `client_workouts_v1` and `client_plan_version_v1` (replaces CW-ADR-037 decision 7 and open point 1; asks C5, C8) | 🟡 Proposed | Dec 2026 |
| [CW-D-41](adr/CW-ADR-041-client-visibility-window.md) | The program's "Show past workouts" and "Show upcoming" settings limit what `client_workouts_v1` returns (D06.4); the most generous active program wins, null is all | 🟡 Proposed | Dec 2026 |
| [CW-D-42](adr/CW-ADR-042-habits-in-the-calendar.md) | Habits are added from the calendar's hover menu, assigned in a side drawer and shown in the day columns like workouts; the existing calendar design stays (board 02g, D08.2) | 🟡 Proposed | Dec 2026 |
| [CW-D-43](adr/CW-ADR-043-plan-change-broadcast.md) | A database trigger sends a tiny Realtime Broadcast (`plan:<client id>`, `plan_changed`, version only) when a client's plan version is raised, so an open client app updates at once | 🟡 Proposed | Dec 2026 |
| [CW-D-44](adr/CW-ADR-044-dashboard-tasks-feed-touchpoints.md) | Dashboard (D09.3): private manual tasks with select and Mark as done; automatic tasks worked out when read ("Program ending soon" only); live feed of finished workouts and logged meals, reactions on workouts only via D07.2; one gym-wide touchpoint goal set by the head coach; no Message button; Needs attention shows clients with every ticked filter; one layout at every width with scrolling cards | 🟡 Proposed | Dec 2026 |
| [CW-D-45](adr/CW-ADR-045-client-profile-and-targets-on-profile-tab.md) | A coach can read and edit a client's profile details and daily targets on the Profile and settings tab: a narrow read view, and a write function the client repo provides (migration 0023) | 🟡 Proposed | Dec 2026 |
| [CW-D-46](adr/CW-ADR-046-coach-set-targets-own-table.md) | A coach's targets are saved in our own table `coach.client_targets` (not in the client app's tables); the client app's API reads them through `client_targets_v1`, and a change raises the client's plan version. Changes the targets part of CW-D-45 | 🟡 Proposed | Dec 2026 |
| [CW-D-47](adr/CW-ADR-047-client-plans-on-the-calendar.md) | Plans (D08.1): a coach-only stretch of days with priorities and a daily plan, set from a Plans drawer on the calendar; the orange underline, the Plan tag and the day notes come from plans (boards 02e, 02f) | 🟡 Proposed | Dec 2026 |
| [CW-D-48](adr/CW-ADR-048-coach-profile-own-table.md) | The profile details a coach fills (name, date of birth, sex, height, phone, address, goal) are saved in our own table `coach.client_profiles`; the client app's API reads them through `client_profile_v1` and shows them locked; a change raises the plan version. Changes the profile part of CW-D-45 | 🟡 Proposed | Dec 2026 |
| [CW-D-49](adr/CW-ADR-049-notifications-on-client-activity.md) | Notifications (D07.3): database triggers write the bell's rows when a client finishes a workout or logs a meal; the assigned coach only; missed workout not yet | 🟡 Proposed | Dec 2026 |
| [CW-D-50](adr/CW-ADR-050-one-coach-per-client.md) | One client has one coach (one active coach per client per gym); the head coach sees all clients but is not a second coach. Already enforced by the database; no co-coaching | 🟡 Proposed | Dec 2026 |
| [CW-D-51](adr/CW-ADR-051-client-workout-progress-read.md) | A client's coach-workout progress is read from the client app's `app.coach_workout_progress` through a read-only `coach_read` view (migration 0029); a finished workout shows Done by the client app's rule; the results endpoint returns marks and comments; exercise ids stay the same when a coach re-publishes | 🟡 Proposed | Dec 2026 |
| [CW-D-52](adr/CW-ADR-052-workout-thread-client-replies.md) | A client can reply to a coach's comment: one flat thread per workout, three owner-only functions the client app calls (migration 0031), messages streamed live on the private channel, a reply is not a touchpoint | 🟡 Proposed | Dec 2026 |
| [CW-D-53](adr/CW-ADR-053-coach-live-thread-stream.md) | The coach web app receives thread messages live through our API as server-sent events (never Supabase from the browser), with catch-up by message id | 🟡 Proposed | Dec 2026 |
| [CW-D-54](adr/CW-ADR-054-dashboard-period-filter.md) | The whole Dashboard follows a start and an end date (opens on the current week, up to 366 days): the cards, Needs attention, Live feed and My Task follow them; follow-up tasks are made from the cards; Touchpoints stays weekly; search lives in Needs attention | 🟡 Proposed | Dec 2026 |
| [CW-D-55](adr/CW-ADR-055-web-hosting-firebase.md) | The web app is hosted on Firebase Hosting instead of Hostinger; the API stays on Cloud Run and the data on Supabase. Supersedes the web half of CW-D-07 once Accepted | 🟡 Proposed | Dec 2026 |

---

## CW-D-01 · One shared Node.js API for both apps
**Status:** ⛔ Superseded by CW-D-23 (see [CW-ADR-023](adr/CW-ADR-023-coach-api-in-this-repo.md))

**Context:** The Android client app already has a Node.js API hosted on Google Cloud. The coach web app works on the same data: a coach assigns a workout, the client logs it; autonomy, streaks and "Needs attention" depend on both sides.

**Decision:** Extend the existing Node.js API with coach modules and use it for both apps.

**Why:** One place for business rules and security; both apps always behave the same; no duplicate auth, hosting or testing.

**Rejected:**
- *Separate coach API on the same database* — rules written twice and drifting apart, two services writing the same tables.
- *Rewrite the API from scratch* — it's already live; only worth it if the existing backend is seriously flawed.

**Consequences:** Changes must stay backward-compatible for installed Android builds. Plan to move the backend out of the Android repo into its own repo (`fitsphere-api`) with care, since its deploy pipeline is tied to the current repo.

---

## CW-D-02 · Separate repo for the coach web app
**Status:** ⛔ Superseded by CW-D-23 (see [CW-ADR-023](adr/CW-ADR-023-coach-api-in-this-repo.md))

**Decision:** New repo for the web app (e.g. `fitsphere-coach-web`). The API stays in its own repo.

**Why:** Different stack, release cycle and `CLAUDE.md` from the Android app; clear ownership.

**Consequences:** The web app gets its typed API client generated from the API's OpenAPI spec.

---

## CW-D-03 · Supabase Postgres as the database
**Status:** ✅ Accepted

**Decision:** Keep using Supabase Postgres. Reuse the existing tables (`workout`, `nutrients`, `exercise`); create new tables (gyms, coaches, programs, calendar activities, notifications, etc.) in the same Supabase account.

**Why:** Already in use by the Android app; one source of truth.

**Consequences:** All schema changes go through versioned migrations (see CW-D-14).

---

## CW-D-04 · Web app talks only to the API
**Status:** ✅ Accepted

**Decision:** The browser calls the Node.js API only. It never queries Supabase directly. The Supabase secret key lives only in the API.

**Why:** One place for tenant isolation, roles and business rules (OWASP A01 Broken Access Control is the top risk for this app).

**Rejected:** Calling Supabase from the browser with RLS alone — splits business logic between frontend and database.

---

## CW-D-05 · Multi-tenancy by `gym_id`
**Status:** ⛔ Superseded by CW-D-25 (see [CW-ADR-025](adr/CW-ADR-025-coach-schema-tenancy-and-assignment.md))

**Decision:** Every table holding gym data has a `gym_id`. The API takes `gym_id` from the logged-in user (never from the request), checks permissions in one policy module (role × action × resource), and Supabase **Row Level Security** acts as a second line of defence.

**Consequences:** Every API endpoint needs a test proving a coach from another gym gets 403/404. Indexes on `gym_id`, `client_id`, `coach_id` and date columns.

---

## CW-D-06 · Frontend: React + Vite + TypeScript (Stack 1)
**Status:** ✅ Accepted

**Options compared:**

| | Stack 1: React + Vite (static) on Hostinger | Stack 2: Next.js on Hostinger Node.js | Stack 3: Angular on Firebase |
|---|---|---|---|
| Traffic handling | ★★★ | ★★☆ | ★★★ |
| Hosting cost | $0 (existing plan) | $0 (Business/Cloud plan only) | $0 (free tier) |
| Time to MVP | Fastest | Medium | Medium |
| Complexity | Low | Medium (runs a server) | Medium |

**Decision:** Stack 1.

**Why:** The app sits behind a login, so server rendering/SEO adds nothing; static files are the cheapest and easiest to scale; uses the Hostinger plan already paid for; fastest to build with Claude Code.

**Revisit if:** we need a backend-for-frontend layer or a public marketing site in the same app (then consider Next.js).

---

## CW-D-07 · Hosting
**Status:** ✅ Accepted

**Decision:**
- Web app → **Hostinger** (existing plan, on a subdomain), static files with long cache headers.
- API → **Google Cloud Run** (auto-scales, scales to zero, free tier covers ~2M requests/month).
- Secrets → **Google Secret Manager**.
- CI/CD → **GitHub Actions** (lint → typecheck → test → deploy).

**Why:** Minimum or zero hosting cost while handling the expected traffic.

**Hostinger plan (existing, domain `appbaytech.com`):**

| Resource | Plan | What it means for the web app |
|---|---|---|
| Disk space | 100 GB | Build output is a few MB — plenty |
| RAM / CPU | 1024 MB / 1 core | Only matters for PHP/server code; static files barely use it |
| Inodes (file count) | 400,000 | Build output is a few dozen files — fine. User images go to R2 (CW-D-13) |
| Websites | 100 | Coach app fits as one subdomain |
| Max processes / PHP workers | 80 / 40 | Not used (no PHP, no server) |
| Bandwidth | Unlimited | No traffic limit for static files |
| Server location | Asia (India) | Low latency for Indian gyms |
| Backups | Singapore | Not critical — code is in GitHub, data in Supabase/R2 |

**Hosting setup:**
- Subdomain: `coach.appbaytech.com` (proposed), free SSL, force HTTPS.
- Upload the Vite `dist/` folder to the subdomain's folder under `public_html`.
- `.htaccess`: SPA fallback to `index.html`, 1-year cache for `/assets/*`, no cache for `index.html`, compression, security headers.
- Deploy from GitHub Actions over FTP/FTPS (or SSH if available); credentials in GitHub secrets only.
- Run the Cloud Run API in `asia-south1` (Mumbai) so web, API and users are all in India.

**Not on Hostinger:** the Node.js API (Cloud Run) and user images (Cloudflare R2).

---

## CW-D-08 · UI: Tailwind CSS + shadcn/ui
**Status:** ✅ Accepted

**Decision:** Tailwind CSS v4 (CSS-first `@theme` tokens) for styling; shadcn/ui (on Radix) for components; Lucide icons; shadcn Charts (Recharts) for the dashboard.

**Why:** Components are copied into our repo, so we own and edit them; Radix gives accessibility (keyboard, focus, screen readers) for WCAG 2.2; Claude Code works well with it; small CSS bundle.

**Trade-offs:** We maintain the component code ourselves; long class lists should be pulled into components.

---

## CW-D-09 · Calendar: FullCalendar Standard + dnd-kit
**Status:** ✅ Accepted

**Decision:**
- **FullCalendar Standard** (MIT, free) for week/month views, moving activities between days and clicking a day to add.
- **dnd-kit** for reordering exercises, building supersets and dragging from the exercise library.
- shadcn menus/dialogs for copy, delete, multi-select and the Lifestyle view.

**Why:** shadcn's Calendar is only a date picker. FullCalendar gives ready calendar views; dnd-kit gives accessible drag-and-drop with a keyboard sensor.

**Constraints:** Don't use FullCalendar Premium (paid commercial licence). Every drag action needs a keyboard "Move to… / Copy to…" alternative (WCAG 2.5.7). Theme FullCalendar with Tailwind variables.

---

## CW-D-10 · Frontend data layer
**Status:** ✅ Accepted

**Decision:** TanStack Router (routing), TanStack Query (server data and caching), TanStack Table (tables), React Hook Form + Zod (forms), typed API client generated from OpenAPI.

**Why:** Type-safe end to end; Query caching cuts API calls (lower Supabase egress cost).

---

## CW-D-11 · Tables: Supabase does the work, TanStack Table shows it
**Status:** ✅ Accepted

**Decision:** Sorting, filtering and pagination run in Supabase via the API (e.g. 25 rows per page). TanStack Table runs in server-side mode (`manualSorting`, `manualFiltering`, `manualPagination`) and handles display and bulk select.

**Rejected:** Using Supabase's Table Editor — it's a developer/admin tool, not something coaches use.

---

## CW-D-12 · CSV export
**Status:** ✅ Accepted

**Decision:** Coach chooses the fields. Selected rows or the current page are exported in the browser; "export all clients" is generated by the API and streamed back (background job for big gyms, rate-limited).

---

## CW-D-13 · Media storage
**Status:** ✅ Accepted

**Decision (updated Nov 2026):**
- **Images** (exercise thumbnails, coach/client uploads in calendar threads, profile photos) are stored on **Cloudflare R2**.
- **Cloudflare Images** (transformations) resizes and converts them on the fly (thumbnail sizes, WebP/AVIF), reading from R2.
- **Exercise demo videos** stay as external links (YouTube unlisted / Vimeo).
- **Supabase** stores only the file **key and metadata** (owner, `gym_id`, client, activity, size, type) — not the file itself.

**How uploads work:**
1. Web app asks the Node.js API for an upload URL.
2. API checks the user's gym and permission, then returns a short-lived **presigned R2 upload URL** (R2 is S3-compatible, so the AWS S3 SDK works).
3. Browser uploads the file straight to R2 (the file never passes through Cloud Run).
4. Web app tells the API the upload is done; API saves the key and metadata in Supabase.

**Buckets:**
| Bucket | Contents | Access |
|---|---|---|
| `fitsphere-public` | Exercise library thumbnails, prebuilt program images | Public, via a custom domain with Cloudflare cache |
| `fitsphere-private` | Client and coach uploads (thread images, progress photos) | Private; API returns short-lived **signed URLs** after a permission check |

Object keys are prefixed by gym: `gyms/{gym_id}/clients/{client_id}/…` so files are easy to find, audit and delete per gym.

**Why:**
- R2 charges **no egress fees**, so serving images to coaches and clients doesn't grow the bill with traffic (egress was the main Supabase cost risk).
- Free tier: **10 GB storage, 1M writes and 10M reads per month**; after that $0.015/GB-month.
- Cloudflare Images Free plan includes **5,000 unique transformations a month**, then $0.50 per 1,000.
- Keeps Supabase egress for database traffic only, which delays the need for a bigger Supabase plan.

**Rejected:**
- *Supabase Storage* (previous decision) — 1 GB storage and 5 GB egress on the free plan; image traffic would eat the same egress quota as the database.
- *Storing images in Cloudflare Images itself* — paid plan only ($5 per 100,000 stored + $1 per 100,000 delivered); R2 + transformations is cheaper at our size.
- *Hosting videos on R2* — possible later, but large video files would use up the free storage fast and need streaming; external links are enough for the MVP.

**Consequences:**
- New secrets in Google Secret Manager: R2 account ID, access key, secret key, bucket names. Never in the web app.
- Keep the number of image sizes small (e.g. 3 widths) — each width counts as a unique transformation.
- Set CORS on the R2 bucket to allow uploads only from the web app's domain.
- Deleting a client or gym must also delete their R2 objects.

**Open:** max upload size for images in calendar threads (see `docs/FITSPHERE_COACH_WEBAPP.md` → Open questions).

---

## CW-D-14 · Backend standards
**Status:** ⛔ Superseded by CW-D-24 (see [CW-ADR-024](adr/CW-ADR-024-coach-api-standards.md))

**Decision:**
- Node.js LTS (pinned in `.nvmrc` and `engines`); TypeScript strict, converting existing JS file by file.
- Keep the existing framework; add modules under `src/modules/{dashboard, clients, calendar, programs, coaches, notifications}` (routes → service → repository).
- Zod on every request; OpenAPI generated from Zod.
- Database access through the Supabase **connection pooler**.
- Migrations with **Supabase CLI** in the backend repo; `supabase gen types typescript` for shared types.
- One error format; structured JSON logs to Cloud Logging.
- Rate limits on login, bulk assign and CSV export; paginate every list.

---

## CW-D-15 · Testing and quality
**Status:** ✅ Accepted

**Decision:** Vitest + React Testing Library + MSW (frontend), Vitest + Supertest against local Supabase (API), Playwright (E2E), axe (accessibility, WCAG 2.2 AA), ESLint with `no-deprecated` + Prettier, all run in GitHub Actions.

---

## CW-D-16 · AI-assisted development with Claude Code
**Status:** ✅ Accepted

**Decision:** Build with Claude Code. One `CLAUDE.md` per repo. Context7 MCP for current library docs (to avoid deprecated APIs). Stop hook runs typecheck + lint + tests. AI-written code is reviewed like any human change.

---

## CW-D-17 · Cost plan
**Status:** ✅ Accepted

| Service | While building | At go-live |
|---|---|---|
| Hostinger | Existing plan | Existing plan |
| Cloud Run | Free tier | Free tier / a few dollars |
| Supabase | Free | **Pro (~$25/month)** — more egress, projects not paused |
| Cloudflare R2 + Images | Free (10 GB, no egress fees, 5,000 transformations) | Free tier; then $0.015/GB-month and $0.50 per 1,000 transformations |
| GitHub + Actions | Free | Free |

Google Cloud budget alerts are set up from day one.

---

## CW-D-18 · Designs as Claude artifacts
**Status:** ✅ Accepted

**Decision:** UI/UX designs are shared as Claude artifact links, not Canva. Current design: [FitSphere Coach — Web](https://claude.ai/artifact/S1BBcDkWgLnqPnNPLjfqsH?sk=8sowdQAFUHY3z5iDAv7WuA#page-dcb81aee8d83).

---

## CW-D-19 · MVP scope
**Status:** ✅ Accepted

**In:** Dashboard (Needs attention), Clients (list, streaks, summary, services, autonomy, CSV export, audit trail), client calendar (actions, supersets, threads, media, Lifestyle view, trainings), Programs (incl. prebuilt, bulk assign), Coaches, Notifications.

**Out (future):** client/task priorities, white-label branding and invite links, slot booking, UPI payments, wearables, chat and broadcast, check-in forms, challenges/badges, Indian food database, %1RM and injury modifiers, assistant-coach role, waivers, multi-language.

---

## CW-D-20 · Roles: Admin and Coach
**Status:** 🟡 Proposed

**Proposal:** Two roles for MVP. **Admin** sees the whole gym and manages coaches; **Coach** sees only their own clients. Dashboard content follows the role.

**To confirm:** whether an Assistant-coach role is needed in MVP.

---

## CW-D-21 · Calendar inside each client
**Status:** 🟡 Proposed

**Context:** An early scope note listed tabs as Dashboard, Clients, Calendar, Programs. The requirements doc lists Dashboard, Clients, Coaches, Programs, with the calendar inside each client.

**Proposal:** Follow the requirements doc — calendar opens from a client's profile; Coaches is a top-level tab.

**To confirm** with the product owner.

---

## CW-D-22 · Auth provider
**Status:** 🟡 Proposed (Supabase Auth confirmed as the Android app's provider; see [CW-ADR-022](adr/CW-ADR-022-auth-provider.md))

**Proposal:** Supabase Auth, the same provider as the Android app. Options considered: Firebase Auth via Supabase third-party auth, another managed provider (custom auth rejected).

**Rule regardless of choice:** the API verifies the JWT on every request and loads the user's `gym_id` and role.

---

## CW-D-23 · Coach API as a separate service in this repository
**Status:** 🟡 Proposed (see [CW-ADR-023](adr/CW-ADR-023-coach-api-in-this-repo.md))

**Context:** The existing FitSphere API (Android repo) has no coach routes or gym concept; the owner directed that coach API code live in this repo and the existing API stay where it is.

**Decision:** `apps/web` and `apps/api` in this repo; two services share one Supabase database; the coach API writes only to the `coach` schema and reads `app`.

**Rejected:** Extending the existing API in the Android repo; moving the whole API to a new repo.

---

## CW-D-24 · Coach API standards
**Status:** 🟡 Proposed (see [CW-ADR-024](adr/CW-ADR-024-coach-api-standards.md))

**Decision:** Fastify 5 + strict TypeScript on Node 24; every route declares its access rule; Zod validation with OpenAPI generated from it; plain-SQL migrations with our own runner (not the Supabase CLI); `pg` through the transaction pooler.

---

## CW-D-25 · Coach schema, gym tenancy and client assignment
**Status:** 🟡 Proposed (see [CW-ADR-025](adr/CW-ADR-025-coach-schema-tenancy-and-assignment.md))

**Decision:** New `coach` schema with `gyms`, `gym_members` (admin or coach) and our own `client_assignments` (one active coach per client); `gym_id` on every gym table; API checks plus RLS under a restricted database role; Admin and Coach roles stay in `coach`, `app.user_roles` unchanged.

---

## CW-D-26 · Exercise history search and metrics
**Status:** 🟡 Proposed (see [CW-ADR-026](adr/CW-ADR-026-exercise-history-search.md))

**Context:** Design screen 02c adds a History icon on each calendar exercise. It opens a search over everything the client has logged, with close match by default ("Dumble" finds every dumbbell exercise), an Exact match switch, and Exercise history / Workouts / Metrics tabs. It is not in the MVP list (CW-D-19).

**Proposal:** Search and metrics run in the coach API, not the browser: Postgres `pg_trgm` plus a small synonym table for close match, case-insensitive full-name compare for exact match, paged results per tab, metrics (best set, Epley estimated 1-rep max, sessions, top-weight change) computed on the server. Scoped to one client inside the caller's gym and role; search text is never logged.

**Rejected:** Browser-side matching (downloads whole histories, breaks pagination); an external search service (copies client health data to a third party).

**To confirm** with the business owner: that this is in MVP scope, the Epley formula, the synonym list, units for non-kg exercises, history range, and read access to `app` workout data (CW-ADR-025 open point).

---

## CW-D-27 · Media: presigned links, same flow as the client app
**Status:** 🟡 Proposed (see [CW-ADR-027](adr/CW-ADR-027-media-presigned-links.md)); CW-D-13 stays ✅ Accepted until this is approved

**Context:** The Android app uploads photos with presigned R2 links from the API (private bucket, 1 MB per file, 5-minute read links). CW-D-13 also assumes a public bucket and Cloudflare Images for the web app.

**Proposal:** The web app uses the same flow for all user media: API signs PUT and GET links, the browser talks to R2 only through them, R2 keys stay on the server, and the web app needs no media domain setting.

**Rejected:** CW-D-13 as written (two delivery paths); R2 keys in the browser; streaming every photo through the API.

**To confirm** with the business owner: exercise thumbnails (read links or a small public bucket), Cloudflare Images, the upload size limit for calendar attachments.

---

## CW-D-28 · Own client link and read-only views
**Status:** 🟡 Proposed (see [CW-ADR-028](adr/CW-ADR-028-own-client-link-and-read-views.md))

**Context:** The client app repo has `app.links`, `user_roles` and an "access only through an accepted link" rule; its D-90 gives the coach app its own schema. The sprint plan (D02.1, C-D7) keeps the client link in schema `coach`.

**Proposal:** Everyone, coaches included, is an `app.users` row; `coach.gym_members` holds role and gym; `coach.client_links` is created only when the client accepts an invitation; the coach API reads `app` data through `coach_read` views; gym isolation by row level security (CW-ADR-025).

**Rejected:** Reusing `app.links` (one coach per client, no gym); coaches outside `app.users`.

**To confirm** with the business owner: head coach access to trainee data, how coach targets and plans reach the phone, how the coach API reaches `app` in production.

---

## CW-D-29 · Compliance, streak, touchpoint and next-due formulas
**Status:** 🟡 Proposed (see [CW-ADR-029](adr/CW-ADR-029-compliance-streak-touchpoint-formulas.md))

**Context:** Task D04.1 refers to formulas "in spec", but no document defines them, and the acceptance criteria list the streak rules as TBC.

**Proposal:** Training % = done ÷ (done + missed) over 7/30/90 days, today excluded until done; nutrition % = share of days on track (a meal logged, calories within ±15 % of target, protein at least 85 % of target); streak = consecutive days with no missed or due workout, rest days and days with nothing planned count; touchpoints = every coach action on the client's calendar this week (bursts by one coach on one client within 10 minutes count once; head coach actions count) against the gym's weekly goal; status set by the client app, and a planned workout the client did not mark becomes **due** from the next day (never auto-missed; owner's decision, 27 Nov 2026); next due = the earliest planned workout or meal from today. Computed on request in one pure module. No plan means no number, never 0 %.

**Rejected:** counting today as missed; auto-marking a workout missed after 6 hours or at the end of the day (replaced by "due"); stored numbers updated by jobs (revisit if lists are slow).

**To confirm** with the business owner: the nine open points at the end of the ADR.

---

## CW-D-30 · Client invitations, accept function, dev-only simulated accept
**Status:** 🟡 Proposed (see [CW-ADR-030](adr/CW-ADR-030-client-invitations-and-simulated-accept.md))

**Context:** The Clients board needs an Invited view and an Add client dialog. The schema already holds client invitations; how a real client accepts (C-D7) is open; rule 10 forbids emails for now.

**Proposal:** An invited client is a pending `coach.invitations` row; one database function turns an acceptance into an active client; the simulated accept is a dev-only SQL file plus a route gated by `ALLOW_SIMULATED_ACCEPT` that the API refuses to start with in production; no email and no invented link (`CLIENT_INVITE_URL` optional); one shared limit of 20 invitations a day.

**Rejected:** a new `invited` client status; the simulated accept as a normal migration; email; guessing the client app's accept URL.

**To confirm** with the business owner: C-D7 (how a real client accepts), keeping the "simulate accept" switch (a seed script alone is simpler).

---

## CW-D-31 · Coach invitation link preview and invitation-led sign-up
**Status:** 🟡 Proposed (see [CW-ADR-031](adr/CW-ADR-031-invitation-link-preview-and-invite-led-sign-up.md))

**Context:** Opening a coach invitation link lets anyone create an account with any email, asks the invited person to choose Head coach or Coach, and lands on log-in instead of create-account. The sign-up screen cannot read the invitation because every route that does needs a signed-in account.

**Proposal:** A public, rate-limited `GET /v1/coach/invitations/preview?token=` returns the gym name, invited name, email and role of a pending, unexpired invitation (generic errors otherwise). The link opens `/signup?invite=<token>`, where the email is filled and locked, the role choice and gym name are hidden ("You are joining {gym} as a coach"), and a "Sign in" link remains. The accept-time email check stays as the real lock.

**Rejected:** an invite code the person types; the email and role inside the URL; asking the API whether an email already has an account.

**To confirm** with the business owner: exposing the invited email to the holder of the link (fallback: show name and gym only and let the person type the email).

---

## CW-D-32 · Client details the coach can fill when adding a client
**Status:** 🟡 Proposed (see [CW-ADR-032](adr/CW-ADR-032-client-details-on-invitation.md))

**Context:** The Add client dialog collected only name, email, coach and the service switches. The client app holds a profile (date of birth, sex, height, phone, address) and nine kinds of target, and coaches want to fill them in. The client owns their profile (private, Q-059) and the coach API never writes the client app's tables.

**Proposal:** Every detail is optional. They are kept in one new column, `coach.invitations.details`. The coach-owned ones (goal, referred by, time zone) are copied to `coach.gym_clients` on acceptance. The profile and targets are only suggestions: they are checked against the client app's own limits, never shown back or logged, and removed when the invitation is accepted or cancelled. How the client app receives them is part of C-D7.

**Rejected:** writing `app.profiles` / `app.targets` from the coach API; collecting and discarding; showing a pending client's details in the Invited list.

**To confirm** with the business owner: that personal details (date of birth, phone, address) may be collected this way; the hand-over to the client app (C-D7); the safer alternative of collecting only goal, referred by and time zone.

---

## CW-D-33 · Add a client directly
**Status:** 🟡 Proposed (see [CW-ADR-033](adr/CW-ADR-033-add-client-directly.md))

**Context:** No invitation link or email can be sent yet (rule 10, C-D7). The owner wants a client to be active as soon as the coach adds them, so the coach can plan their calendar, and to see the coach's details when they log in with the same email. One email may be an active client only once inside a gym, but may belong to several gyms.

**Proposal:** `POST /v1/coach/clients` creates the client in one transaction: a pending user made by a function the client repo provides (not by the coach API), then the active client row, link and audit entry. The client claims the pending user when they log in with that confirmed email. A person who already has an account still needs to accept. In development a stand-in function plays the client repo's, for `@seed.fitsphere.test` emails only; in production the API answers 503 until the client repo ships the real one.

**Rejected:** the coach API inserting `app.users` with an invented age confirmation; dropping the foreign keys to `app.users`; linking a coach to an existing account by email alone.

**To confirm** with the business owner and the client app team: the pending-user function and claim step, an expiry for clients who never log in, and how an existing account is added.

---

## CW-D-34 · Client tags, archive and restore, export audit
**Status:** 🟡 Proposed (see [CW-ADR-034](adr/CW-ADR-034-client-tags-archive-export.md))

**Context:** D05.1 needs tags, archiving and a CSV export with a column picker. No document says who manages tags, what archiving does to the coach link, or what an export audit row holds. CW-D-12 (Accepted) already splits the export between browser and API.

**Proposal:** gym-wide tags (any member tags own clients, only the head coach renames or deletes); archive ends the coach link and keeps the client, restore returns them to the previous coach or one the head coach picks; export columns come from a fixed list with no email, phone or health data, and every export writes an audit row without names or values.

**Rejected:** tags per coach; deleting clients; exporting contact details.

**To confirm** with the business owner: who may rename or delete tags, and whether the head coach may export contact details.

---

## CW-D-35 · Client page and private coach notes
**Status:** 🟡 Proposed (see [CW-ADR-035](adr/CW-ADR-035-client-page-and-private-notes.md))

**Context:** D05.2 needs the client page of board "ClientCalendar2" and private notes with pin. The data model has no table for notes about a client.

**Proposal:** one page per client with ten tabs, two of them live (Profile and settings, Check-ins and notes) and the rest "Coming soon"; a new table `coach.client_notes`, private to the gym's coaches who can see the client and never shown to the client.

**Rejected:** reusing `activity_comments`; showing the client's phone, birth date or health details; a Message button.

**To confirm** with the business owner: whether a new coach sees earlier notes, and which tab holds the notes.

---

## CW-D-36 · Programs
**Status:** 🟡 Proposed (see [CW-ADR-036](adr/CW-ADR-036-programs.md))

**Context:** D08.3, D08.4 and D09.1 need the Programs page, builder and assign of boards 04, 04a and 04b. Who edits a program, what a template is, and how program edits reach clients were not decided.

**Proposal:** both Standard and Live programs, type fixed at creation; the head coach sees and edits any program; a coach sees, copies and assigns their own and head coaches' programs and edits only their own; every program belongs to a gym and can be assigned, with no templates and no copying (owner, 2 Dec 2026); archive instead of delete; program edits update assigned clients' future days that are not done and not edited on the client's calendar (owner's choice, 1 Dec 2026); the exercise search, workout API and editor are built once and shared with the calendar.

**Rejected:** copy-once assignment; changing the type after creation; deleting programs.

**To confirm** with the business owner: what archiving a program with active clients does.

---

## CW-D-37 · Workouts: real exercises, Publish, plan version
**Status:** 🟡 Proposed (see [CW-ADR-037](adr/CW-ADR-037-workouts-publish-and-sync.md))

**Context:** the client app will show coach-planned workouts. The owner asked (1 Dec 2026) for real exercises only, a Publish step that holds edits until published again, and a cheap "has anything changed?" so phones don't download the whole plan on every sync.

**Proposal:** one workout content model; exercises only from FitSphere's or the gym's list; movement pattern as free text per gym and exercise; calendar items start as drafts, edits to published items go to a working copy until Publish; soft deletes; a per-client plan version raised by a trigger; read-only `coach_client` views (published only) for the client app's API.

**Rejected:** free-text exercises; edits live on Save; two sets of normalised rows; time-based sync; push messages for now.

**To confirm** with the business owner and the client repo team: who builds the phone's read path and which role reads `coach_client`.

---

## CW-D-38 · Assign programs and send changes to clients
**Status:** 🟡 Proposed (see [CW-ADR-038](adr/CW-ADR-038-assign-and-sync.md))

**Context:** D09.1 needs Assign, Clients on this program and Option A sync (CW-D-36) under the Publish rule (CW-D-37).

**Proposal:** assigning creates published calendar items (Replace or Keep both); each item records its program day and whether a coach changed it; program edits are sent by Publish changes when the program's switch is on, to future, planned, not hand-changed days; Remove keeps the past; every program can be assigned.

**Rejected:** sending on every save; per-client sync; assigning as drafts.

**To confirm** with the business owner: that assigning publishes at once, and Publish changes rather than automatic sending.

---

## CW-D-39 · Needs-attention alert rules, snooze and the "Showing" switcher
**Status:** 🟡 Proposed (see [CW-ADR-039](adr/CW-ADR-039-needs-attention-alert-rules-and-snooze.md)). Build authorised 1 Dec 2026: the user relayed the product owner's approval of the draft rules; the owner's name and date are still to be recorded.

**Context:** D09.2 depends on CQ-31 (alert thresholds), which is not written down anywhere; the requirements list the rules as TBC (open question 4).

**Proposal:** eight rules (missed workouts in a row 2, training not logged 1, no food logged 2 days, training and nutrition under 50 % over 7 days, protein under 85 % of target on 5 of 7 days, no weigh-in 7 days, plan ends within 7 days), defaults overridable per gym in `coach.alert_settings` with no settings screen; computed on request. Snooze hides all of a client's alerts from the person who snoozed, until 00:00 of a day up to 30 days ahead. "Showing" switcher for the head coach narrows the list, counts and tiles.

**Rejected:** check-in, habit, message and program-ending rules for now; "Training due" for upcoming workouts; a snooze shared by every coach; a thresholds settings screen.

**Confirmed by the user (1 Dec 2026):** show only "No food logged" when both it and "Nutrition under 50%" would fire; "Program ending soon" after D08.3 and D09.1; thresholds screen after the MVP; design v2; keep "Head coach" as the role name for now.

**To confirm** with the business owner: their name and approval date; the snooze, switcher, tiles and old-needs choices listed in CW-ADR-039, open point 2.
## CW-D-40 · Client app reads workouts through two functions
**Status:** 🟡 Proposed (see [CW-ADR-040](adr/CW-ADR-040-client-workouts-read-function.md))

**Context:** the FitSphere phone app, built against contract 1, calls `coach.client_plan_version_v1` and `coach.client_workouts_v1`. If either is missing every client sees "no coach".

**Proposal:** two `security definer` functions in schema `coach` that filter by the client's own id, a version table bumped by triggers (C8), and the existing `published_at` and soft deletes. The `coach_client` views get no grants. Breaking changes become `client_workouts_v2`.

**Rejected:** giving the client API role table access; an md5 of the plan as the version (kept only as a fallback idea).

**To confirm** with the client team: the database role to grant execute to (today the owner role, `postgres`).

## CW-D-41 · How far the client sees: the program's visibility settings
**Status:** 🟡 Proposed (see [CW-ADR-041](adr/CW-ADR-041-client-visibility-window.md))

**Context:** D06.4 asks for a calendar setting for how far ahead the client can see. The Program settings dialog already stores "Show past workouts" and "Show upcoming" per program (`show_past_days`, `show_upcoming_days`), but nothing applied them to what the client app reads.

**Proposal:** `client_workouts_v1` applies them (migration 0021). The client sees (today - past) to (today + upcoming - 1); null is all; with several active programs the most generous wins; no active program means no limit; hand-added workouts are limited too; "today" is the client's own time zone, else the gym's. The plan version rises when a program's two settings change and when a training starts, ends or is deleted.

**Rejected:** a separate per-client setting (a second setting that could contradict the program's).

**To confirm** with the client team: the phone sees fewer days than before for clients on a program with a limit, and it must ask again on a new day to see the window slide, because the version does not move at midnight.

---

## CW-D-42 · Habits live in the calendar, added like workouts
**Status:** 🟡 Proposed (see [CW-ADR-042](adr/CW-ADR-042-habits-in-the-calendar.md))

**Context:** D08.2 needs a way for a coach to give a client habit targets (water, mobility, no screens at night) with a unit, range, reminder and repeat. The first idea was a separate Habits view of the calendar.

**Proposal:** no separate view. The coach hovers an empty day and picks **Habit** next to Workout, Rest day, Program and Paste (board 02g · 1); a side drawer, built like the workout drawer, assigns it (02g · 2); the habit then shows in the day columns like a workout (02g · 3). The existing calendar design is not changed.

**Rejected:** a separate Habits tab or view (three options were drawn and not chosen).

**To confirm:** the "met" rule (inside target ± range), whether an unlogged day counts as missed, and how the client app reads habits (a read function like CW-D-40 is likely needed, with the client team).

---

## CW-D-43 · Tell the client app at once when its plan changes
**Status:** 🟡 Proposed (see [CW-ADR-043](adr/CW-ADR-043-plan-change-broadcast.md))

**Context:** a published workout reached the phone only after a refresh.

**Proposal:** a trigger on the plan version sends a Realtime Broadcast message with only the version number on the client's own private channel; the phone then re-checks as it does today (option A, chosen 2 Dec 2026).

**Rejected:** push notification for now; sending the workout in the message.

**To confirm:** Realtime enabled on the project; the client team's subscription; push for closed apps later.

---

## CW-D-44 · Dashboard: tasks, live feed, touchpoint goal and card layout
**Status:** 🟡 Proposed (see [CW-ADR-044](adr/CW-ADR-044-dashboard-tasks-feed-touchpoints.md))

**Context:** D09.3 asks for tasks (manual and automatic), a live feed with expandable items, a touchpoints card and goal setting; acceptance: automatic tasks clear when fixed, a feed reaction counts as a touchpoint. The Dashboard reuses, and never rebuilds, what the Clients and Programs tabs own; their decisions win where they overlap.

**Decision:** manual tasks are private to their owner (select, then Mark as done; edit and delete with Undo). Automatic tasks are worked out each time the list loads, so they clear when fixed; the MVP has only "Program ending soon" (Standard programs, 7 days, the Programs tab's end date; not a Needs-attention alert, replacing CW-ADR-039 C3). The live feed shows finished workouts and logged meals of the last 7 days; a workout's time comes from the client's log, paired as the Clients tab's workout results pair them; reactions only on workouts, through D07.2. One weekly touchpoint goal for the gym, changed only by the head coach. On the touchpoints card, Message is a placeholder that does nothing and says "coming soon" (chat is out, CW-D-19; Dashboard owner, 3 Dec 2026). Needs attention shows clients with every ticked filter, with a Clear filters button. One layout at every width; list cards are fixed height, scroll and load more at the bottom.

**Why:** "clear when fixed" is always true when tasks are worked out when read; one gym goal fits the existing table and role; reusing the Clients tab keeps one source per behaviour; the layout is what the Dashboard owner asked for.

**Rejected:** stored automatic tasks (a job or Programs code would keep them in step and they could go stale); more automatic tasks for the MVP; a goal per coach or client; a client picker in the feed; chat from the touchpoints card.

**Consequences:** no migration: a marked-done automatic task is a hidden row using the existing `coach_tasks.automatic` column; `lastDate()` in the Programs tab is exported (no behaviour change) so its end-day rule is reused. Architect note: a done time saved on the calendar item would score higher than the pairing for the feed's workout time, but that table belongs to the Clients tab.

**To confirm:** Unnati: the feed using her pairing (O4), "Last contact" (O7); Mudit: `lastDate()`; the owner: the spec's acceptance criteria.

---

## CW-D-45 · A coach reads and edits a client's profile details and daily targets
**Status:** 🟡 Proposed (see [CW-ADR-045](adr/CW-ADR-045-client-profile-and-targets-on-profile-tab.md))

**Context:** CW-D-33 keeps the details a coach types when adding a client in the client app only, so the coach cannot see or change them later. The owner chose the compact Profile board (02i | 5) and asked for the Personal details & address and Daily targets cards.

**Proposal:** a narrow read view for one client's details (migration 0023) and a write function the client repo provides; until it exists, only the development stand-in can save. The client's name and email stay read-only.

**Rejected:** the coach API writing the client app's tables; granting the wide `coach_read.client_profiles` view as it is.

**To confirm:** the client repo's answer to Q-059 and its write function; whether the client must agree first.

---

## CW-D-46 · A coach's targets are kept in our own table
**Status:** 🟡 Proposed (see [CW-ADR-046](adr/CW-ADR-046-coach-set-targets-own-table.md))

**Context:** the FitSphere owner kept option A for coach-set targets (FitSphere D-183, 3 Dec 2026): their API stays the only writer of `app.targets` and copies a coach's values at each sync, so the client sees them locked and named. They will not provide a function that writes `app.targets`.

**Proposal:** the coach's targets go in `coach.client_targets` (migration 0024); the PATCH saves there as new values from today in India; `coach.client_targets_v1` is the read function their API calls; a change raises the client's plan version so the `plan_changed` broadcast goes out. Starting targets typed when adding a client become the first rows; the dashboard and alerts read the coach's value first. Changes the targets part of CW-D-45; the profile part waits on their Q-059.

**Rejected:** a client-repo write function (declined); the coach API writing `app.targets`.

**To confirm:** the owner's approval; water as a target or a habit (T8); our dates for T1 to T5.

---

## CW-D-47 · Plans: coach-only priorities for a stretch of days
**Status:** 🟡 Proposed (see [CW-ADR-047](adr/CW-ADR-047-client-plans-on-the-calendar.md))

**Context:** D08.1. A coach wants to set what a client should focus on for a stretch of days (a few weeks), with an optional note for each weekday, and see it on the calendar. The table `coach.client_plans` already exists (migration 0005, no overlap per client).

**Proposal:** a Plans API (list, add, change, delete) and the screens of boards 02e (Plans drawer opened from the calendar toolbar) and 02f (Add plan form). Plans are coach-only: the client app never reads them. On the calendar a plan shows as the orange line under each day it covers, the "Plan · week N" tag on the week, a "Current plan" band under the toolbar and the day's note for coaches. This **replaces** the earlier stand-in where the line and tag followed a program's dates; the program name stays on the week as before.

**Rejected:** a new table (the existing one fits); showing plans to the client; keeping the program-driven line and tag.

**To confirm:** that plans never go to the client app; the length limit (up to 365 days, from the table); that two plans may not overlap; that the underline and tag follow plans and not programs.

---
## CW-D-48 · A coach's profile details for a client are kept in our own table
**Status:** 🟡 Proposed (see [CW-ADR-048](adr/CW-ADR-048-coach-profile-own-table.md))

**Context:** the FitSphere owner decided (D-184, 3 Dec 2026) that every profile detail a coach fills takes preference over the client's own and shows locked on the phone. FitSphere will not provide a function that writes `app.profiles`; their Q-059 is answered: a coach may read and set an active client's name, date of birth, sex, height, phone and address.

**Proposal:** the details go in `coach.client_profiles` (migration 0025), saved from Add client, on acceptance and from the Profile tab (no more 503); `coach.client_profile_v1` is the read function their API calls; a changed value raises the client's plan version. The forms use the client app's own validation rules. Changes the profile part of CW-D-45.

**Rejected:** a client-repo write function (declined); the coach API writing `app.profiles`.

**To confirm:** the owner's approval; whether the Profile tab should also change the goal.

---
## CW-D-49 · Notifications are written by database triggers on client activity
**Status:** 🟡 Proposed (see [CW-ADR-049](adr/CW-ADR-049-notifications-on-client-activity.md))

**Context:** D07.3. The bell and its API exist but nothing creates a notification. Clients log in the Android app, which writes the shared database.

**Proposal:** migration 0028: a trigger when a published calendar workout becomes `done` (`workout_finished`) and one when a meal is inserted into `app.meals` (`meal_logged`). The assigned coach only, not the head coach; nothing for archived clients, clients with no coach, or a switched-off service. Text carries a name and title or meal type, no health data. Errors are swallowed so a client's save never fails; the dummy-data seed switches the triggers off.

**Rejected:** polling the read views; writing on page open; copying the head coach; a trigger on `app.workouts`.

**To confirm:** the owner's approval; a trigger on the client app's `app.meals`; what CQ-35 covers (not written down in the repo); missed workout later (needs a daily job).

---
## CW-D-50 · One client has one coach
**Status:** 🟡 Proposed (see [CW-ADR-050](adr/CW-ADR-050-one-coach-per-client.md))

**Context:** the business owner changed a rule on 3 Dec 2026: one client is associated with one coach. The database already enforces it (`client_links_one_active_coach`, migration 0002; CW-ADR-028), but it was a phase 1 default, not a recorded business rule.

**Proposal:** a client has exactly one assigned coach in a gym; the head coach sees all clients but is not a second coach. No code change.

**Rejected:** several coaches per client (co-coaching).

**To confirm:** the owner's approval; what happens to a coach's clients when the coach leaves or is deactivated.

---
## CW-D-51 · A client's coach-workout progress is read from the client app's table
**Status:** 🟡 Proposed (see [CW-ADR-051](adr/CW-ADR-051-client-workout-progress-read.md))

**Context:** the phone now saves a coach workout's marks, comments and timer to `app.coach_workout_progress` (client repo D-177, migration 0044). The web showed Planned, then Due.

**Proposal:** a read-only `coach_read.coach_workout_progress` view (migration 0029); a published workout shows Done by the client app's rule (D-176); the results endpoint returns the marks and comments; exercise ids stay the same when a coach edits and republishes.

**Rejected:** copying completions into `app.workouts` with a `plan_activity_id`; matching by day only.

**To confirm:** the owner's name and approval date; photos in the drawer; whether the stored status should follow progress for the dashboard and notifications.

## CW-D-52 · A client can reply to a coach's comment
**Status:** 🟡 Proposed (see [CW-ADR-052](adr/CW-ADR-052-workout-thread-client-replies.md))

**Context:** a coach can comment on a client's workout but the client cannot answer; the phone's per-exercise comment is one string the coach cannot reply to. The owner wants a conversation that feels like a chat app. The client team builds the phone side and their API only calls functions we own.

**Proposal:** one flat thread per published workout; a message may name an exercise; migration 0031 adds `client_conversation_v1`, `client_post_comment_v1` and `client_conversation_version_v1` (owner-only, self only, 20 messages an hour, retry-safe) and triggers that stream each client-visible change on `plan:<client id>`; private notes never leave; a client reply is not a touchpoint; "Client replied" becomes a Needs-attention tag (wording and clear rule to confirm).

**Rejected:** the phone writing into `app` tables; the client API reading `coach.*` directly; a bare "changed" signal with a refetch.

**To confirm:** the owner's name and approval date; client delete or edit; the 20 an hour limit; reactions on a single message; push for a closed app and whether it shows a text preview; Legal review before real users; whether a draft allows a private note.

---
## CW-D-53 · The coach web app receives thread messages through our API (SSE)
**Status:** 🟡 Proposed (see [CW-ADR-053](adr/CW-ADR-053-coach-live-thread-stream.md))

**Context:** `CLAUDE.md` rule 1 forbids the browser from calling Supabase; the coach side still needs a chat feel.

**Proposal:** a server-sent-events endpoint on our API, fed by the database, with catch-up by message id on every reconnect.

**Rejected:** the browser joining Realtime directly (breaks rule 1); polling only (replies take seconds).

**To confirm:** the owner's name and approval date; Cloud Run request time limit, instances and cost; whether the client list and dashboard also stream.

## CW-D-54 · The whole Dashboard follows a start and an end date
**Status:** 🟡 Proposed (see [CW-ADR-054](adr/CW-ADR-054-dashboard-period-filter.md))

**Context:** the Dashboard showed how clients stand right now; the owner first asked for Today / Week / Month / Year, then (4 Dec 2026) for weekly only.

**Proposal:** the current calendar week in the gym's time zone everywhere on the Dashboard; the existing Needs-attention rules judged inside the week; To-do shows this week's tasks and gets weekly tasks made from the cards.

**Rejected:** a period control; rolling windows; a second, period-only set of metrics.

**To confirm:** the owner's name and approval date; whether Touchpoints should follow the dates (with a goal that scales); whether each follow-up task should list its clients; the time a Year-length range takes on a large gym.

## CW-D-55 · The web app is hosted on Firebase Hosting
**Status:** 🟡 Proposed (see [CW-ADR-055](adr/CW-ADR-055-web-hosting-firebase.md))

**Context:** CW-D-07 puts the static web app on Hostinger. The API now runs on Cloud Run (Mumbai); the developer said in chat on 4 Dec 2026 that Firebase Hosting is approved.

**Proposal:** serve `dist/` from Firebase Hosting (`firebase.json`: SPA fallback, cache and security headers, CSP for our API, Supabase Auth and R2). The API stays on Cloud Run and the data on Supabase.

**Rejected:** staying on Hostinger; Railway; Firebase Functions or Firestore.

**To confirm:** the owner's name and approval date; the final web address; whether Hostinger is switched off. `CLAUDE.md` "Hosting and deploy" is updated only once this is Accepted.

---
## How to add a decision

```markdown
## D-XX · Title
**Status:** 🟡 Proposed | ✅ Accepted | ❓ Open | ⛔ Superseded by D-YY
**Context:** what problem or question led to this
**Decision:** what we chose
**Why:** the main reasons
**Rejected:** other options and why not
**Consequences:** what this means for the code, cost or team
```

Also add a row to the Summary table.

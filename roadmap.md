# Nordflix roadmap

Features are split into **Backend (B)** and **Frontend (F)**. Backend carries more of the grade, so
it comes first in each milestone. Tick items (`[x]`) as they land and fill in the owner.

Status: `[ ]` not started · `[~]` implemented, some checks still need the full stack · `[x]` done and verified.
“Mock API” means we tried the UI with `npm run dev:mock`.

- **10 December 2026:** Playback worked with the real backend.
- **12 December:** We tested search, country restrictions, My list, billing, cancellation and concurrent plan changes on separate PostgreSQL and MongoDB instances. Chrome used the mock API. The playback API test used mocks for Cassandra and video storage.
- **Before recording:** Run `node scripts/check-demo.mjs` on the seeded Docker setup. Follow the [demo guide](project.md#7-video-guide-max-10-minutes) to check resume in a second browser, expired links, live cluster updates and failover.

Legend: **Must** = needed for the graded scenarios · **Should** = strengthens the grade · **Stretch** = only if time is left.

---

## Milestones

| # | Milestone | Done when |
|---|---|---|
| M0 | Infrastructure up | `docker compose up` starts every database with replication working, Keycloak realm imported |
| M1 | API skeleton + mock data | Backend verifies Keycloak tokens, routes to shards, seed fills all stores |
| M2 | Scenario: profiles | Fig 2 works end to end |
| M3 | Scenarios: browse + playback | Fig 3 and Fig 4 work end to end, progress continues across browsers |
| M4 | Scenario: subscription | Fig 5 works end to end, including concurrency conflict |
| M5 | Local demo | Cluster status page, fault-tolerance demo rehearsed, video recorded. Cloud hosting is optional. |

---

## Backend

### M0 – Infrastructure

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| B0.1 | `docker-compose.yml` skeleton, network, named volumes, `.env.example` | Must | | [x] |
| B0.2 | PostgreSQL shard **FI**: primary + synchronous standby (official image, `pg_basebackup` script, `synchronous_standby_names`) | Must | | [x] |
| B0.3 | PostgreSQL shard **SE**: same as B0.2 | Must | | [x] |
| B0.4 | PostgreSQL schema on both shards: `accounts`, `profiles` (+ max-3 trigger), `plans`, `subscriptions` (`version` column), `payment_methods`, `invoices`, `subscription_events`, `watchlist` | Must | | [x] |
| B0.5 | MongoDB 3-node replica set `rs0` + init script; `titles` collection with indexes (text on title/actors/description, `availability.country`, `genres`) | Must | | [x] |
| B0.6 | Cassandra 2 nodes (capped heap), keyspace RF 2, tables `watch_history_by_profile_month`, `progress_by_profile` | Must | | [x] |
| B0.7 | MinIO `minio-a` + `minio-b`, bucket `media`, replication a → b (sample clips + artwork are uploaded by the seed, B1.7) | Must | | [x] |
| B0.8 | Keycloak realm JSON: realm `nordflix`, client `nordflix-web` (public, PKCE), roles, user-profile attribute `country`, `country` token mapper + `nordflix-api` audience, 10 demo users with fixed ids | Must | | [x] |
| B0.9 | Healthchecks + start order (Cassandra nodes one after another, Mongo init after all nodes) | Should | | [~] |

### M1 – API skeleton and data

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| B1.0 | TypeScript setup: strict `tsconfig`, `tsx` dev script, `tsc` build, Vitest, shared API types in `src/types/` (ESLint not added yet) | Must | | [x] |
| B1.1 | Express app: config from env (validated with `zod`), JSON errors, request logging, `X-Served-By` header | Must | | [~] |
| B1.2 | Auth middleware: JWT verification via Keycloak JWKS (`jose`), role guard `requireRole()` | Must | | [~] |
| B1.3 | PostgreSQL **shard router** `getShard(region)` + read fallback to standby, transaction retry on deadlock | Must | | [~] |
| B1.4 | Mongo, Cassandra, MinIO client modules (with fallback to `minio-b`) | Must | | [~] |
| B1.5 | `GET /api/me` + first-login provisioning of the account row on the right shard | Must | | [~] |
| B1.6 | Seed generator: ~2,000 accounts split FI/SE, ~4,300 profiles, subscriptions, ~25,600 invoices | Must | | [~] |
| B1.7 | Seed generator: ~400 titles (~1,850 episodes), per-country availability windows, popularity; generated sample videos (ffmpeg) + SVG artwork in MinIO | Must | | [~] |
| B1.8 | Seed generator: ~150,000 Cassandra history rows + ~138,000 progress rows linked to real profile and title ids | Must | | [~] |
| B1.9 | Link demo Keycloak users to seeded accounts (shared `infra/keycloak/demo-users.json`) | Must | | [~] |
| B1.10 | Demo-feature flag `DEMO_FEATURES`: accept `X-Demo-Country` header only when on | Must | | [x] |

### M2 – Profiles (Fig 2)

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| B2.1 | `GET/POST/PATCH/DELETE /api/profiles` with ownership checks | Must | | [~] |
| B2.2 | Max 3 profiles: DB trigger + friendly API error (409 `PROFILE_LIMIT`; also `PROFILE_NAME_TAKEN`, `LAST_PROFILE`) | Must | | [~] |
| B2.3 | Deleting a profile also deletes its Cassandra history and watch list | Should | | [~] |

### M3 – Browse, search and playback (Fig 3, Fig 4)

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| B3.1 | `GET /api/catalogue` search + filters, licensed-in-country-today filter, result count | Must | | [x] (local MongoDB + PostgreSQL) |
| B3.2 | `GET /api/catalogue/rows`: Continue watching (Cassandra + Mongo), Popular in country | Must | | [~] |
| B3.3 | `GET /api/titles/:id` with seasons, episodes and per-episode progress | Must | | [~] |
| B3.4 | Entitlement service (active subscription + licence) | Must | | [~] |
| B3.5 | `POST /api/playback/:id/start` → presigned URL (10 min) + resume position | Must | | [~] |
| B3.6 | `PUT /api/playback/progress` → upsert progress + append history (consistency ONE) | Must | | [~] |
| B3.7 | `GET /api/history?month=` reads a single partition | Should | | [~] |
| B3.8 | Watch list API (`GET /api/watchlist`, `PUT`/`DELETE /api/watchlist/:titleId`) | Should | | [x] (local MongoDB + PostgreSQL) |

### M4 – Subscription and billing (Fig 5)

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| B4.1 | `GET /api/subscription` (plan, status, next payment, payment method, invoices) | Must | | [x] |
| B4.2 | Mock payment provider module | Must | | [x] |
| B4.3 | `POST /api/subscription/change` in a transaction, optimistic lock → 409, deadlock retry | Must | | [x] (two requests, one invoice) |
| B4.4 | `POST /api/subscription/cancel` (cancel at period end) | Must | | [x] |
| B4.5 | `PUT /api/subscription/payment-method` (brand + last4 only) | Should | | [x] |
| B4.6 | Invoice "PDF" receipt endpoint (simple generated text/PDF) | Stretch | | [ ] |

### M5 – Demo and robustness

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| B5.1 | `GET /api/cluster`: node health, PG replication state + lag, Mongo replica roles, Cassandra peers, MinIO replication, rows per shard | Must | | [~] (partial cluster) |
| B5.2 | Demo scripts: counts per shard, query standby, `cqlsh` progress query, stop/start nodes | Should | | [~] (scripts/demo.sh) |
| B5.3 | TSDoc on every exported function, `REFERENCES.md` complete | Must | | [x] |
| B5.4 | API checks for all four scenarios (Node fetch) | Should | | [~] (scripts/check-demo.mjs) |

### Stretch backend

| ID | Feature | Notes |
|---|---|---|
| BS.1 | Content upload (Fig 6): upload to MinIO, metadata + availability to MongoDB, role `content_manager` | Third scenario |
| BS.2 | Support lookup (Fig 7): cross-database read, password reset via Keycloak admin API, role `support_agent` | Fig 7 wireframe is missing in Part 1 |
| BS.3 | GDPR: export my data, delete my account across all stores | Matches Part 1 section 5.1 |
| BS.4 | HLS packaging (ffmpeg) with several quality levels | Matches Part 1 section 5.3 |
| BS.5 | Simple recommendations from watch history genres | |

---

## Frontend

### M0–M1 – Base

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| F0.1 | Vite + React + TypeScript app (`react-ts`), router, top bar and layout matching the wireframes | Must | | [~] |
| F0.2 | Typed API client (shared types from backend) that attaches the Keycloak token and shows errors | Must | | [~] |
| F1.1 | Login (Fig 1): `keycloak-js` redirect, logout, "Create account" via Keycloak registration with country | Must | | [~] |
| F1.2 | Optional: Keycloak login theme styled like Fig 1 | Stretch | | [ ] |

### M2 – Profiles (Fig 2)

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| F2.1 | "Who's watching?" grid, select profile (stored in app state) | Must | | [x] (mock API) |
| F2.2 | Edit side panel: name, display language, subtitles, Save, Delete | Must | | [x] (mock API) |
| F2.3 | "+ Add profile" with "Limit reached (3/3)" state | Must | | [x] (mock API) |

### M3 – Browse and playback (Fig 3, Fig 4)

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| F3.1 | Search box + results with "N titles available in <country>" | Must | | [x] (mock API) |
| F3.2 | Filter chips: All / Movies / Series / Genre / Year / Audio language | Must | | [x] (mock API) |
| F3.3 | Rows: Continue watching (progress bars), Popular in <country> | Must | | [x] (mock API) |
| F3.4 | Country switcher (FI/SE/NO/DK/IS), hidden when demo features are off | Must | | [x] (mock API) |
| F3.5 | Movies / Series pages (same component, filtered) | Should | | [x] (mock API) |
| F4.1 | Title page: metadata, Resume button, + My list, season dropdown, episode list with progress | Must | | [x] (mock API) |
| F4.2 | HTML5 player using the presigned URL, seeks to resume position | Must | | [x] |
| F4.3 | Progress reporting every 10 s, on pause and on page close | Must | | [x] (mock API) |
| F4.4 | My list page | Should | | [x] (mock API) |
| F4.5 | Friendly messages for "not available in your country" / "subscription inactive" | Should | | [x] (mock API) |

### M4 – Subscription (Fig 5)

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| F5.1 | Account layout with side menu (Profile, Subscription, Payment method, Billing history, Viewing history) | Must | | [x] (mock API) |
| F5.2 | Plan cards, current plan, Save changes, Cancel subscription with confirm dialog | Must | | [~] (plan change checked in mock UI, cancellation checked via API) |
| F5.3 | Billing history table | Must | | [x] (mock API) |
| F5.4 | Payment method card + "Change" (mock form, test values only) | Should | | [~] (API checked) |
| F5.5 | 409 conflict → "Your plan was changed on another device, reloading" | Must | | [x] (mock API, two tabs) |

### M5 – Demo

| ID | Feature | Priority | Owner | Status |
|---|---|---|---|---|
| F6.1 | Separate status page at `/cluster` (live checks every 2 s) | Must | | [~] (mock UI and partial cluster API) |
| F6.2 | Loading and error states everywhere, no blank screens | Should | | [~] |

### Stretch frontend

| ID | Feature | Notes |
|---|---|---|
| FS.1 | Admin console: Upload content (Fig 6) | Needs BS.1 |
| FS.2 | Support lookup page (Fig 7) | Needs BS.2 |
| FS.3 | Privacy & data page: export / delete account | Needs BS.3 |

---

## Suggested team split (5 people)

Adjust freely; fill the Owner columns above.

| Person | Area |
|---|---|
| 1 | Infra: Compose, PostgreSQL replication, cloud VM + HTTPS (B0.1–B0.4, deploy.md) |
| 2 | Infra: MongoDB, Cassandra, MinIO, Keycloak realm (B0.5–B0.9) |
| 3 | Backend: auth, shard router, profiles, subscription (B1.1–B1.5, M2, M4) |
| 4 | Backend: seed data, catalogue, playback, cluster status (B1.6–B1.9, M3, B5.1) |
| 5 | Frontend: all F items; video recording and editing |

# BloodHub — Emergency Blood Donation Network

BloodHub is a full-stack web application that connects blood **donors**, **recipients**, and
**hospitals** so that blood requests can be matched with nearby, eligible donors quickly —
including during mass-casualty "incidents" where speed matters most. It is built for Bangladesh
specifically (the location system is the full Bangladesh division → district → upazila
administrative hierarchy, phone numbers are canonicalized to `+880`), but nothing about the
architecture is Bangladesh-specific beyond that data set.

This README is the single source of truth for the project: what exists, how it works, how to run
it, what is and isn't finished, and what a team picking this up next should do first. It assumes
the reader has no prior context beyond what's written here.

**Current status: pilot-ready, not launch-ready.** It has been built, code-reviewed, and verified
to compile/type-check cleanly, but has **not** been exercised against a live Firebase project or
clicked through end-to-end by a human tester, and has no automated test suite. Treat it as a
feature-complete pilot build for a small, trusted community (e.g. one campus, one city district),
not as a hardened, publicly-launched product. See [Known Gaps](#known-gaps--whats-missing) and
[Before You Trust This](#before-you-trust-this-manual-test-checklist).

---

## Table of Contents

1. [Tech Stack](#tech-stack)
2. [Architecture Overview](#architecture-overview)
3. [Data Model (Firestore Collections)](#data-model-firestore-collections)
4. [Features — Implemented and Working](#features--implemented-and-working)
5. [Page-by-Page / Route Map](#page-by-page--route-map)
6. [API Routes Reference](#api-routes-reference)
7. [Security Model](#security-model)
8. [Design Decisions That Need Your Judgment](#design-decisions-that-need-your-judgment)
9. [Known Gaps / What's Missing](#known-gaps--whats-missing)
10. [Before You Trust This: Manual Test Checklist](#before-you-trust-this-manual-test-checklist)
11. [Setup Instructions](#setup-instructions)
12. [Project Structure](#project-structure)
13. [Environment Variables Reference](#environment-variables-reference)
14. [Roadmap](#roadmap)
15. [Glossary](#glossary)

---

## Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| Framework | **Next.js 14** (App Router, `app/` directory) | Deployed as a full server app (not a static export) — server components, API routes, and cron jobs all run server-side |
| Language | **TypeScript** (most files) + a handful of legacy **JSX** files | See [Known Gaps](#known-gaps--whats-missing) for which files still need a TS conversion |
| Hosting (target) | **Vercel**, free Hobby tier | Chosen specifically because it supports server API routes *and* scheduled cron jobs on the free tier |
| Database | **Firebase Firestore** (NoSQL document DB), free Spark plan | No billing account/card required |
| Auth | **Firebase Authentication** | Email/password, Google OAuth, and a custom passwordless email-OTP flow. Admin access is a custom claim on top of a normal Firebase Auth account, not a separate system |
| Transactional email | **Resend** | Free tier (3,000 emails/month as of writing — reverify current limits before relying on this at scale) |
| UI framework | **React 18** | |
| Styling | **Tailwind CSS** + **shadcn/ui** (Radix UI primitives) | `components/ui/*` is the full shadcn/ui component set (buttons, dialogs, forms, tables, toasts, calendar, carousel, sidebar, etc.) |
| Icons | **lucide-react** | |
| Forms/validation | **react-hook-form** + **zod** | |
| Backend logic | **Next.js API routes** (`app/api/**/route.ts`) | Server-side only, uses the Firebase **Admin** SDK (full-trust, bypasses Firestore security rules) |
| Scheduled jobs | **Vercel Cron** (`vercel.json`) | Two jobs — see [Cron Jobs](#cron-jobs) |

**Why Vercel + Firebase Spark instead of Firebase Hosting + Cloud Functions?** Firebase Hosting's
free tier only serves static sites, and Cloud Functions require the paid Blaze plan even at $0
actual usage. Vercel's free Hobby tier provides a real Node.js server runtime — needed here for
rate-limited API routes, admin-authenticated actions, and scheduled cron jobs — with no card
required, so the entire backend is implemented as Next.js API routes instead of Firebase Functions.

---

## Architecture Overview

```
┌──────────────────────┐        ┌──────────────────────────────┐        ┌────────────────────┐
│   Browser (React)    │ <────> │  Next.js server (Vercel)      │ <────> │  Firebase Auth /    │
│  app/*, components/* │        │  app/api/**/route.ts          │        │  Firestore          │
│  Firebase client SDK │        │  uses Firebase ADMIN SDK      │        │  (Admin SDK bypasses│
│  (rules-restricted)  │        │  (full trust, server-only)    │        │   security rules)   │
└──────────────────────┘        └───────────────┬────────────────┘        └────────────────────┘
                                                  │
                                                  ▼
                                          ┌────────────────┐
                                          │ Resend (email) │
                                          └────────────────┘
```

Two distinct trust paths exist side by side, and understanding the difference matters for anyone
extending this codebase:

1. **Client-direct Firestore access** — most authenticated, "regular account" flows (dashboards,
   editing your own profile, creating a request as a signed-in recipient, an admin editing
   incidents) talk to Firestore **directly from the browser** using the Firebase client SDK. These
   reads/writes are only as safe as `firestore.rules` makes them — the rules file is the *real*
   authorization layer for this path, not anything in the React code.
2. **Server API routes (Admin SDK)** — anything that needs to be trusted, rate-limited, or kept
   secret from the client (quick/no-login submissions, OTP codes, sending email, admin actions,
   cron jobs) goes through `app/api/**/route.ts`, which uses `lib/firebase-admin.ts` — a
   server-only Firebase Admin SDK client that **bypasses Firestore security rules entirely**. This
   is why quick (no-login) registrations and requests are only ever written server-side: it's what
   makes the rate limiting in `lib/rate-limit.ts` actually enforceable (a user can't just call the
   Firestore SDK directly from devtools and skip the rate limit, because there is no
   client-writable path to those documents at all — see `firestore.rules`).

---

## Data Model (Firestore Collections)

Firestore is schemaless, so this is the model as enforced by application code + `firestore.rules`,
not a formal schema file.

### `users/{uid}`
The central profile document. Doc ID is the Firebase Auth UID for registered accounts, or a
random auto-ID for "quick" (no-login) entries.

| Field | Type | Notes |
|---|---|---|
| `fullName` / `name` | string | `fullName` on registered accounts, `name` on quick entries (inconsistent naming inherited from how the two flows evolved separately — see [Known Gaps](#known-gaps--whats-missing)) |
| `email` | string | Registered accounts only |
| `bloodGroup` | string | One of `A+ A- B+ B- AB+ AB- O+ O-` |
| `phoneNumber` / `phone` | string | Canonicalized to `+880…` on registered signups (see `lib/security.ts`) |
| `whatsappNumber` | string | Used for admin-in-the-loop verification (see below) |
| `location` | string | `"SubDistrict, District, Division"` — see [Location system](#location-system) |
| `coordinates` | `{lat, lng}` \| null | Optional, from browser geolocation |
| `role` | `"donor" \| "recipient" \| "hospital" \| "supporter"` | Drives which dashboard renders (`app/dashboard/page.tsx`) |
| `type` | `"quick"` (only present on quick registrations) | Distinguishes public, unauthenticated directory entries from full accounts |
| `authMethod` | `"password" \| "google" \| "email_otp"` | |
| `verificationStatus` | `"unverified" \| "pending" \| "verified"` | Admin-controlled — see [Verification](#verification--moderation) |
| `notifyPreference` | `"all" \| "urgent_only"` | Donors get `"all"`, supporters get `"urgent_only"` |
| `notificationsEnabled` | boolean | Master on/off switch; also drives the donor dashboard's "pause" toggle |
| `eligibleAgainAt` | ISO date string \| null | Rest-period end date — see [Donor Eligibility](#donor-eligibility--rest-period) |
| `lastDonationConfirmedAt` | ISO date string \| null | |
| `donationConfirmationMethod` | `"admin" \| "self_reported" \| null` | |
| `pendingSelfReportedDonation` | boolean | Set when a donor self-reports; cleared once an admin confirms |
| `lastNudgedAt` | ISO date string \| null | Used by the weekly supporter-nudge cron to enforce a 30-day cooldown |
| `expiresAt` | ISO date string (quick users only) | 15 days from registration — read by the daily cleanup cron |
| `deviceId` | string (quick users only) | Used only to key rate limiting |
| `lastActiveAt` | Firestore timestamp | Updated on dashboard load; feeds the admin "inactive users" report |
| `createdAt` | Firestore server timestamp | |

### `requests/{id}`
The single collection for all blood requests — quick (no-login), recipient-submitted, and
hospital-visible all live here (this used to be split across two differently-shaped collections;
consolidated as part of this project's fixes — see the legacy `bloodRequests` note below).

| Field | Type | Notes |
|---|---|---|
| `patientName` | string | |
| `bloodGroup` | string | |
| `quantity` | number | Units requested |
| `urgency` | `"Critical" \| "Urgent" \| "Moderate"` | `"Critical"` triggers the supporter broadcast (see [Notifications](#notifications-all-via-resend-libemailts)) |
| `location` | string | Same `"SubDistrict, District, Division"` format as user location |
| `hospital` / `hospitalAddress` | string | Optional |
| `contactPhone` | string | |
| `notes` | string | Optional free text |
| `status` | `"active" \| "fulfilled" \| ...` | Only the request's owner (or an admin) may change this — see [Security Model](#security-model) |
| `recipientId` | string | Owner field for recipient-submitted requests |
| `uid` | string | Legacy owner field (older/donor-submitted requests) |
| `type` | `"quick"` (present on quick submissions only) | |
| `responses` | number | |
| `donorsMatched` / `donorsNotified` | number | Written by `lib/donor-matching.ts` after the matching pass |
| `notifiedAt` | ISO date string | Guards against double-notifying the same request |
| `createdAt` | Firestore server timestamp | |

### `incidents/{id}`
Mass-casualty / emergency-mode records, created by a hospital account or an admin, that drive the
`/incident` page and the homepage's live alert banner.

Fields: `title`, `description`, `active` (boolean), `hospitalId` (owner), `createdAt`.

### `donorResponses/{id}`
A donor "accepting" an active incident from `/incident`. Fields: `donorId`, `incidentId`,
`createdAt`. Read by the hospital dashboard's "Donor Responses" tab.

### `donations/{id}`
An append-only donation history log, written only by `POST /api/admin/confirm-donation`. Fields:
`donorId`, `date`, `confirmedBy` (`"admin"`), `createdAt`. Powers the donor dashboard's "Donation
History" panel.

### `otpRequests/{email}`
Ephemeral, server-only. Holds a **hashed** (SHA-256) one-time code, the draft signup profile (so
the form data isn't lost/re-asked once the code is verified), an expiry, and an attempt counter.
Never client-readable — see `lib/otp.ts`.

### `rateLimits/{kind_deviceId}`
Ephemeral, server-only. A rolling 24-hour hit list per device, keyed separately for
`register_{deviceId}` and `request_{deviceId}` so the two limits don't share a bucket. Never
client-readable — see `lib/rate-limit.ts`.

### Legacy / denied collections
`bloodRequests` (superseded by the unified `requests` collection above — kept read-denied to
non-admins in `firestore.rules` in case stale data remains), `emailRateLimits`, `verificationLogs`
(written by a Cloud Function that no longer exists — email verification now uses Firebase Auth's
built-in `sendEmailVerification()` directly). All three are explicitly denied all client read/write
access.

---

## Features — Implemented and Working

### Authentication (three sign-up/login methods, one unified profile)
- **Google OAuth** (one tap). New Google sign-ins complete a short "finish your profile" step
  (blood group, phone, location) before the account is usable — this is what makes them visible to
  donor matching and notifications.
- **Passwordless email one-time code.** A 6-digit code is generated server-side, hashed (SHA-256)
  before storage, emailed via Resend, and expires after **10 minutes** with a **5-attempt** cap
  (`lib/otp.ts`). On success, a Firebase custom token is minted (`adminAuth().createCustomToken`)
  and the client finishes sign-in with `signInWithCustomToken`. Because this account type has no
  password, a **separate login-only OTP endpoint** (`/api/auth/send-login-otp` +
  `/api/auth/verify-login-otp`) exists so these users can log back in later — this is distinct from
  the signup OTP endpoint, which requires full profile fields and rejects emails that already have
  an account.
- **Email + password** (the original/traditional flow) — Firebase Auth email/password, with
  `sendEmailVerification()` gating dashboard access until the link is clicked, and a
  forgot-password flow (`/auth/forgot-password`) using Firebase's built-in password-reset email.
- All three methods write to the **same** `users/{uid}` document shape and land on the same
  role-based dashboard.
- Route protection is handled by `components/auth-guard.tsx` (see [Security
  Model](#security-model) for the exact matching logic) — public routes are open to everyone,
  `verifiedRoutes` (`/dashboard`, `/incident`) additionally require a verified email, and every
  other route requires at minimum a signed-in user.
- `/admin/*` uses a **separate** guard (`components/admin-guard.tsx`) that checks a Firebase Auth
  **custom claim** (`admin: true`) rather than the regular auth flow above. The claim can only be
  granted from a trusted local machine via `scripts/set-admin-claim.js` using a service-account
  key — nothing in the deployed app can self-escalate a user to admin.

### Role-based dashboards (`app/dashboard/page.tsx` routes by `user.role`)
- **Donor dashboard** (`components/donor-dashboard.tsx`) — profile summary, real `verificationStatus`
  badge, an eligibility/rest-period banner, a **pause toggle** (stop being contacted for new
  requests without deleting your profile — persists to Firestore via `notificationsEnabled`),
  self-report-a-donation flow (goes into the admin's confirmation queue), and a donation history
  panel (reads the `donations` collection).
- **Recipient dashboard** (`components/recipient-dashboard.tsx`) — submit a new blood request, a
  **"Find Donors"** panel that searches and ranks real, contactable donors by proximity tier
  (respecting each donor's own pause/rest-period status) with a one-tap call button, and "My Blood
  Requests" with a working **"Mark Fulfilled"** action (gated by the ownership check described in
  [Security Model](#security-model)).
- **Hospital dashboard** (`components/hospital-dashboard.tsx`) — a three-tab interface: **Active
  Requests**, **Emergency Incidents** (create/manage incidents that drive `/incident` and the
  homepage banner), and **Donor Responses** (see which donors accepted the current incident).

### Quick (no-login) flows
For people who need speed over creating an account:
- **Quick Register** (`components/quick-register-modal.tsx` → `POST /api/quick-register`) — name,
  blood group, phone, WhatsApp, location. Creates a public, unauthenticated directory entry
  (`type: "quick"`), rate-limited to 3 per device per 24 hours, and set to auto-expire and be
  deleted **15 days** later (enforced by the daily cleanup cron — this was previously only a
  promise in the UI copy with nothing actually enforcing it).
- **Quick Request** (`components/quick-request-modal.tsx` → `POST /api/quick-request`) — patient
  name, blood group, quantity, urgency, location, hospital, contact phone, notes. Same 3/24h rate
  limit (separate bucket from registrations), writes into the shared `requests` collection, and
  immediately triggers the donor-matching/notification pipeline.
- Both endpoints are **server-only writes** — there is no client-writable Firestore path for
  `type: "quick"` documents, which is what makes the server-side rate limit unbypassable by calling
  Firestore directly from the browser.

### Proximity-based donor matching
`lib/location-match.ts` implements a tiered proximity model over the
`"SubDistrict, District, Division"` location strings already collected at signup — **not** GPS
distance (not every profile has coordinates). Tiers, closest to farthest: **same sub-district** →
**same district** → **same division** → **other**. This tiering powers two features:
1. **Automatic email notification** (`lib/donor-matching.ts`) — on a new request, donors with an
   exact blood-group match, notifications on, and outside their rest period are ranked by tier and
   notified starting from the closest tier outward, expanding to the next tier only if the closer
   ones don't yield at least 5 people (`MIN_DONORS_TO_NOTIFY`) — so a request in a sparse area
   isn't limited to whoever happens to share the exact sub-district.
2. **"Find Donors" search** on the recipient dashboard — the same ranking, surfaced as an
   interactive, tier-labeled list a recipient can search directly.

Matching is **deliberately exact blood-group match only** — it does **not** implement a medical
compatibility chart (e.g. O- as a universal donor). This is a conscious scope decision: an
incorrect compatibility rule is worse than no feature, and a correct one is separate, real work
requiring clinical review (tracked in [Roadmap](#roadmap)).

### Verification & moderation
- **Admin-in-the-loop WhatsApp verification** — a user's WhatsApp number is surfaced to the admin
  as a `wa.me` link; the admin manually confirms contact via WhatsApp, then marks the user verified
  from `/admin` (`POST /api/admin/verify-user`), which flips `verificationStatus` and emails the
  user. Nothing in the backend automatically sends or reads WhatsApp messages — see [Design
  Decisions](#design-decisions-that-need-your-judgment) for why, and [Known
  Gaps](#known-gaps--whats-missing) for what full automation would require.
- **Admin queue for pending donation confirmations** — a donor's self-reported donation
  (`pendingSelfReportedDonation: true`) surfaces in `/admin` for an admin to confirm
  (`POST /api/admin/confirm-donation`), which calculates and stores the rest-period end date,
  logs a `donations` record, and emails the donor.
- **Admin report of inactive registered users** (6+ months since `lastActiveAt`) — surfaced for
  manual review, **not** auto-deleted. See [Design Decisions](#design-decisions-that-need-your-judgment)
  for the reasoning.
- **Quick-registration auto-expiry** — a daily cron deletes quick users past their 15-day
  `expiresAt`.

### Donor eligibility / rest period
- A donor can self-report a completed donation (enters the admin's confirmation queue) or have an
  admin confirm it directly without a prior self-report.
- Once confirmed, `lib/donor-eligibility.ts` calculates `eligibleAgainAt` as
  `donationDate + DEFAULT_REST_PERIOD_DAYS` (**90 days** by default — a single exported constant,
  not hardcoded inline, and explicitly flagged as a general guideline that needs local medical
  confirmation — see [Design Decisions](#design-decisions-that-need-your-judgment)).
- Donors inside their rest period are excluded from new-request email matching
  (`isCurrentlyEligible()` in the same file) and see a rest-period banner on their dashboard.

### Notifications (all via Resend, `lib/email.ts`)
- **New-request matching donors** — exact blood-group match, notifications enabled, outside rest
  period; see [Proximity-based donor matching](#proximity-based-donor-matching) above for the
  ranking/outreach logic.
- **Critical-urgency broadcast** — `urgency === "Critical"` requests additionally email every
  opted-in `role: "supporter"` user (`notifyPreference: "urgent_only"`), regardless of blood group,
  as a broader emergency call-to-action.
- **Weekly supporter nudge** (cron, Mondays 09:00 UTC) — a gentle "consider becoming a donor" email
  to supporters, capped at once per 30 days per person via `lastNudgedAt`.
- **Transactional emails**: OTP codes (signup and login), donation-confirmed (with the calculated
  rest-period end date), and WhatsApp-verification-approved.
- Every send failure is caught and logged without failing the parent request — e.g. a quick request
  is saved successfully even if the notification email fails to send afterward
  (`notifyMatchingDonors(...).catch(...)` in `app/api/quick-request/route.ts`).

### Engagement tiers
At signup, a person chooses to be a **donor** (notified for every matching blood request) or a
**supporter** (only contacted for `"Critical"` emergencies, plus the periodic nudge). Either can
turn off notifications entirely at any time from their profile — this is the same
`notificationsEnabled` field used by the donor dashboard's pause toggle, deliberately kept as one
flag rather than two settings that could drift out of sync.

### Incident (emergency) mode
`/incident` is driven entirely by real Firestore data (the `incidents` collection created by a
hospital or admin) — not hardcoded demo content. When an incident is active: an "EMERGENCY MODE
ACTIVE" banner appears; nearby requests are tagged and surfaced; a live count of nearby, eligible
donors is shown; and a signed-in donor can tap "Accept Donation" to record a `donorResponses`
entry, which the hospital dashboard's "Donor Responses" tab reads in real time. The homepage also
surfaces a live incident banner to every visitor when one is active.

### Location system
Complete Bangladesh administrative hierarchy — all 8 divisions, every district, and every upazila
(sub-district) — used by `components/LocationSelector.jsx` (signup/request forms) and
`components/LocationFilter.jsx` (homepage filtering). This includes Barisal and Mymensingh in
full (10 districts, 60+ upazilas), cross-referenced against multiple independent sources during
research; worth a spot-check against an official government source before a public launch, since
administrative boundaries do occasionally get redrawn.

### Homepage (`app/page.tsx`)
- A real top navigation bar (Login + Quick Register) and a prominent Sign Up call-to-action.
- Live stats (active donors, requests, "lives saved" style counters) read from Firestore.
- A district/division/upazila location filter over the public donor and request lists.
- Browser geolocation is requested (with graceful fallback if denied) to help sort nearby content.
- A blood-type compatibility reference modal (`components/bloo-group-details-modal.tsx`) —
  medically accurate reference content, clearly separated from (and not used by) the actual donor
  *matching* logic described above, which remains exact-match-only.
- Live incident banner when a hospital/admin has an active incident.
- Entry points into Quick Register and Quick Request without needing an account.

### Legal
Draft Terms of Service (`/legal/terms`) and Privacy Policy (`/legal/privacy`) pages, linked from
the homepage footer. **Drafts only** — see [Known Gaps](#known-gaps--whats-missing).

### Theming
Light/dark mode support via `next-themes` (`components/theme-provider.tsx`), with a dedicated
appearance settings page (`app/profile/appearance/page.tsx`).

---

## Page-by-Page / Route Map

| Route | File | Access | Purpose |
|---|---|---|---|
| `/` | `app/page.tsx` | Public | Homepage — live stats, donor/request feeds, quick actions, incident banner |
| `/auth/signup` | `app/auth/signup/page.tsx` | Public | All three sign-up methods |
| `/auth/login` | `app/auth/login/page.tsx` | Public | All three login methods (password, Google, email-code) |
| `/auth/forgot-password` | `app/auth/forgot-password/page.tsx` | Public | Firebase password-reset email flow |
| `/auth/verify-email` | `app/auth/verify-email/page.tsx` | Public (redirect target) | Waits for/handles email-link verification for the password/Google flows |
| `/dashboard` | `app/dashboard/page.tsx` | Signed-in + verified email | Routes to the correct role dashboard (donor/recipient/hospital) |
| `/profile/edit` | `app/profile/edit/page.tsx` | Signed-in | Edit your own profile fields (matches the Firestore-rules-allowed field list — see [Security Model](#security-model)) |
| `/profile/appearance` | `app/profile/appearance/page.tsx` | Signed-in | Theme / appearance settings |
| `/incident` | `app/incident/page.tsx` | Signed-in + verified email | Live emergency-mode view, accept-donation flow |
| `/admin/login` | `app/admin/login/page.tsx` | Public | Admin sign-in (still uses a normal Firebase Auth account — the `admin` claim is what actually grants access) |
| `/admin` | `app/admin/page.tsx` | Admin claim required | Full admin console — see below |
| `/legal/terms` | `app/legal/terms/page.tsx` | Public | Draft Terms of Service |
| `/legal/privacy` | `app/legal/privacy/page.tsx` | Public | Draft Privacy Policy |
| `/quickuser` | `app/quickuser/page.tsx` | Public | Standalone view related to quick (no-login) users |

**Admin console (`/admin`) sections:** Incidents (create/edit/close/clear), Requests, Pending
WhatsApp Verification, Pending Donation Confirmations, Inactive Registered Users (6+ months, manual
review), Users.

---

## API Routes Reference

All routes live under `app/api/**/route.ts`, run server-side on Vercel, and use the Firebase
**Admin** SDK (`lib/firebase-admin.ts`) — meaning they bypass Firestore security rules and are
themselves the enforcement point for anything they touch.

| Route | Method | Auth | Purpose |
|---|---|---|---|
| `/api/auth/send-otp` | POST | None (public) | Signup step 1: validates a full profile draft, rejects if the email already has an account, stores a hashed OTP + profile draft, emails the code |
| `/api/auth/verify-otp` | POST | None (public) | Signup step 2: verifies the code, creates the Firebase Auth user (`emailVerified: true`) and the `users/{uid}` Firestore doc, returns a custom token for client sign-in |
| `/api/auth/send-login-otp` | POST | None (public) | Login (existing account, no password): looks up the account by email, sends a fresh OTP |
| `/api/auth/verify-login-otp` | POST | None (public) | Verifies the login code, returns a custom token |
| `/api/quick-register` | POST | None (public, rate-limited) | Creates a `type: "quick"` public donor entry; 3/device/24h |
| `/api/quick-request` | POST | None (public, rate-limited) | Creates a `type: "quick"` blood request and fires donor-matching notifications; 3/device/24h |
| `/api/notify-request` | POST | None (called client-side right after an authenticated write) | Triggers donor-matching notifications for a **recipient-submitted** (non-quick) request that was just created directly in Firestore by the client. Idempotent — no-ops if `notifiedAt` is already set |
| `/api/admin/verify-user` | POST | Admin claim (`Authorization: Bearer <Firebase ID token>`) | Marks a user's `verificationStatus` as `"verified"`, emails them |
| `/api/admin/confirm-donation` | POST | Admin claim | Confirms a donation, computes and stores `eligibleAgainAt`, writes a `donations` record, emails the donor |
| `/api/cron/cleanup-quick-users` | GET | `Authorization: Bearer <CRON_SECRET>` | Daily (03:00 UTC): deletes quick users past their 15-day `expiresAt` |
| `/api/cron/nudge-non-donors` | GET | `Authorization: Bearer <CRON_SECRET>` | Weekly (Mon 09:00 UTC): emails opted-in supporters not nudged in the last 30 days |

### Cron jobs
Scheduled via `vercel.json`:
```json
{
  "crons": [
    { "path": "/api/cron/cleanup-quick-users", "schedule": "0 3 * * *" },
    { "path": "/api/cron/nudge-non-donors", "schedule": "0 9 * * 1" }
  ]
}
```
Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` for scheduled invocations once
`CRON_SECRET` is set in the project's environment variables — this is what stops the endpoints
being triggerable by anyone who guesses the URL. To trigger a job manually for testing:
```bash
curl -H "Authorization: Bearer YOUR_CRON_SECRET" https://your-app.vercel.app/api/cron/cleanup-quick-users
```

---

## Security Model

- **Firestore security rules** (`firestore.rules`) are the real authorization boundary for every
  client-direct Firestore read/write. Full rule-by-rule reasoning is documented inline in the
  file itself (read it — it's short and thoroughly commented); summary:
  - `users/{userId}`: registered profiles are readable by any signed-in user (they hold PII, so
    not public); quick entries (`type: "quick"`) are publicly readable by design. A user may
    create only their own doc and may update only their own doc, and only a specific allow-listed
    set of fields (name/blood group/phone/location/notification prefs) — fields like
    `verificationStatus` and `eligibleAgainAt` are **not** in that list, so a user cannot
    self-verify or clear their own rest period; only an admin (or server code via the Admin SDK)
    can touch those.
  - `requests/{requestId}`: publicly readable (it's meant to be an emergency board). Any signed-in
    user may create one. **Only the request's own owner** (`recipientId == auth.uid` or, for
    legacy documents, `uid == auth.uid`) or an admin may update it, and only status-related fields
    — not arbitrary rewrites. Quick requests have no owner field, so only an admin can update
    those.
  - `incidents/{id}`: publicly readable. Creatable by an admin, or by a signed-in user whose own
    `users/{uid}.role == "hospital"` **and** who sets themselves as the `hospitalId` — i.e. a
    hospital account can only ever create an incident attributed to itself, not impersonate
    another hospital.
  - `donorResponses/{id}`: a donor may create/delete only their own response
    (`donorId == auth.uid`); readable by any signed-in user (hospitals need to see them).
  - `donations/{id}`: read-only from the client, and only your own records
    (`donorId == auth.uid`); all writes happen server-side via the Admin SDK.
  - `otpRequests/{email}` and `rateLimits/{id}`: fully denied to the client in both directions —
    these exist purely for server-side (Admin SDK) bookkeeping.
  - `bloodRequests`, `emailRateLimits`, `verificationLogs`: legacy collections from earlier
    iterations of the app, explicitly denied all client access in case stale data remains.
  - Default-deny: any collection not explicitly matched above is fully denied.
- **Admin access** is a Firebase Auth **custom claim** (`admin: true`), not a shared password or
  environment-variable secret. It is checked in three independent places, which is deliberate
  defense in depth:
  1. Client-side, by `components/admin-guard.tsx` — fast UX redirect only, not real security.
  2. Server-side, by every `/api/admin/*` route via `lib/admin-auth.ts`'s `requireAdmin()`, which
     verifies the caller's Firebase ID token and checks the `admin` claim on it.
  3. Server-side (Firestore rules), via `isAdmin()` in `firestore.rules`, for any admin action that
     goes through client-direct Firestore writes (e.g. editing an incident from `/admin`).
  The claim itself can **only** be granted by running `scripts/set-admin-claim.js` locally with a
  private Firebase service-account key — there is no code path in the deployed app that can grant
  or escalate it, so it cannot be self-granted via the browser or the public API.
- **Rate limiting** on unauthenticated (quick) submissions is enforced **server-side** via a
  Firestore transaction in `lib/rate-limit.ts`, keyed by a client-generated `deviceId` rather than
  IP address (a whole building/campus can share one public IP, and the goal is to stop casual
  flooding, not build an airtight anti-abuse system for a pilot). Because the `rateLimits`
  collection is fully client-write-denied and quick documents have no client-writable path at all,
  this cannot be bypassed by calling the Firestore SDK directly from the browser — a determined
  person could still clear their `deviceId` and get a fresh bucket, which is an accepted, documented
  limitation for this stage.
- **OTP codes** are never stored in plaintext — only a SHA-256 hash (`lib/otp.ts`), with a 10-minute
  expiry and a 5-attempt cap before the record is invalidated and a new code must be requested.
- **Input sanitization** (`lib/security.ts`) trims/normalizes names, emails, and phone numbers
  (canonicalized to `+880…`) and validates blood group against the fixed allowed set before
  anything is written.
- **Route protection** (`components/auth-guard.tsx`) uses an exact/prefix path matcher
  (`matchesRoute`) rather than a naive `startsWith` check — the earlier naive version treated every
  path as matching the public route `"/"` (since every path starts with `/`), which silently
  disabled login-required protection on `/dashboard` and every other route. The current
  implementation also ensures every non-public route has an explicit redirect for logged-out
  visitors (previously, routes outside both the public list and the "needs verified email" list —
  e.g. `/profile/edit` — had no redirect at all, just an indefinite blank page).

---

## Design Decisions That Need Your Judgment

These are intentional simplifications, not bugs — flagged so a new team doesn't "fix" them into
something worse without the context:

- **The 90-day rest period is a general guideline, not medical advice.** It's a commonly-cited
  figure (WHO and several national blood services reference something in this range for whole
  blood), but the real interval varies by country, donor sex, and donation type (whole blood vs.
  plasma/platelets). Confirm the correct number with a local blood bank/health authority before
  relying on this beyond a pilot — it's a single exported constant
  (`DEFAULT_REST_PERIOD_DAYS` in `lib/donor-eligibility.ts`) to change, and the confirm-donation
  API already accepts a per-call override if you want it configurable sooner.
- **Donor matching is exact blood-group match only**, deliberately **not** a compatibility chart
  (e.g. O- donating to any type). An incorrect compatibility rule could genuinely cause harm,
  which is worse than the current, honest "exact match only" behavior — building and clinically
  verifying a correct compatibility matrix is real, separate work (tracked in
  [Roadmap](#roadmap)).
- **Inactive-user removal is manual, not automatic.** Given this is health-adjacent contact data,
  auto-deleting real accounts felt like the wrong default; the admin console lists candidates
  (6+ months inactive) and a human decides.
- **WhatsApp verification is admin-in-the-loop, not automated.** The app's `wa.me` links open a
  chat for a human admin to send — nothing in the backend sends or reads that message
  automatically. Real automated WhatsApp (send + receive) requires Meta's WhatsApp Cloud API,
  which is free but capped at 5 test recipients until you complete Meta's business verification —
  not built, by design, until the project is ready for that step.
- **Location-based matching uses administrative hierarchy, not literal GPS distance.** Not every
  profile has coordinates, so "closest" is computed as same sub-district → same district → same
  division rather than a haversine distance calculation. This is precise enough to be genuinely
  useful (a same-sub-district donor realistically is closer) without depending on data that isn't
  reliably present for every user.

---

## Known Gaps / What's Missing

Ranked by what matters most for trust in an actual emergency:

1. **No SMS.** Firebase Phone Auth (SMS OTP) requires a billing account attached even at $0 usage,
   which was explicitly avoided to keep the project card-free. If that constraint changes, this
   becomes the strongest available way to verify a real phone number.
2. **No automated WhatsApp.** See [Design Decisions](#design-decisions-that-need-your-judgment) —
   needs Meta business verification to scale past 5 test recipients.
3. **The "Call Emergency Coordinator" button on `/incident` is not wired to a real phone number** —
   it needs an actual person's or organization's number before it's functional. The "Call 999"
   emergency button is real and functional.
4. **No structured blood-compatibility matching** — see above.
5. **Legal pages are drafts, not legally reviewed.** Read the disclaimer text inside them and get
   an actual local legal review — especially around health-adjacent personal-data handling — before
   any public launch.
6. **No automated test suite.** Everything has been verified via a clean TypeScript compile/build
   and manual code review, not by automated tests exercising real user flows. See the [manual test
   checklist](#before-you-trust-this-manual-test-checklist) below — that checklist is a stand-in
   for real test coverage and should ideally become one (Playwright/Cypress for flows, Jest/Vitest
   for `lib/*` unit logic like `donor-eligibility.ts` and `location-match.ts`, which are pure
   functions and easy to unit test).
7. **`any` types remain in roughly 50 places** across the codebase (mostly in Firestore document
   mapping, where the schema isn't formally typed). Not a functional bug — it just means some bug
   categories are only caught at runtime instead of at build/compile time. Lower priority than
   everything above.
8. **A handful of components are still `.jsx`, not `.tsx`**: `LocationSelector.jsx`,
   `LocationFilter.jsx`, `SignUp.jsx`, `BloodRequest.jsx`, `BloodRequestsList.jsx`,
   `DonorsList.jsx` (plus matching `.css` files for some of these, rather than Tailwind). These
   are fully functional but inconsistent with the rest of the (TypeScript + Tailwind) codebase —
   worth converting for long-term maintainability, not urgent.
9. **Inconsistent field naming between quick and registered users** (`name` vs `fullName`, `phone`
   vs `phoneNumber`) inherited from how the two flows evolved separately — functional today because
   each code path reads the field it wrote, but worth normalizing if the two user "shapes" get
   merged or queried together more in the future.
10. **`public/index.html` and `public/404.html`** appear to be leftover artifacts from an earlier
    non-Next.js (e.g. Create React App) prototype. Next.js's App Router does not use either file —
    they are currently inert and safe to delete, but have been left in place rather than removed
    unasked.

---

## Before You Trust This: Manual Test Checklist

This build has been verified to compile cleanly and reviewed line-by-line, but **has not been
exercised against a live Firebase project or clicked through as a real user.** Walk through every
item below with real (or disposable test) accounts before any pilot — not just the happy path:

- [ ] Sign up → receive verification email → click it → land on dashboard
- [ ] Sign up via **Google** (a fresh Google account never used here before) → complete-profile
      step appears → fill it in → land on dashboard with a real profile (confirm in the admin
      console that this user shows the blood group/phone you entered, not blank)
- [ ] Sign up via **email one-time code** → receive a 6-digit code → enter it → land on dashboard
      with no password ever set
- [ ] Log back in as each of the three account types: password account via the password field,
      Google account via "Continue with Google", email-code account via "Log in with a code
      instead" on the login page
- [ ] While logged out, try to visit `/dashboard` and `/profile/edit` directly → both should
      redirect to login
- [ ] Forgot password → receive reset email → set new password → log in
- [ ] Quick-register as a donor (no login) → appears in the admin's user list
- [ ] Submit a quick blood request → a matching donor (with notifications on) receives an email
- [ ] Sign up as a recipient → submit a request → a matching donor receives an email
- [ ] As a donor, mark a request "completed"/"fulfilled" → status updates everywhere it's shown
- [ ] Report a donation as a donor → shows in the admin's pending-donations queue → admin
      confirms → donor sees the rest-period banner and stops appearing in new-request emails
- [ ] Admin: create an incident → the banner appears for *other* browsers/sessions, not just the
      admin's own
- [ ] As a donor, visit `/incident` during an active incident → "Accept Donation" → appears in the
      hospital dashboard's Donor Responses tab
- [ ] Submit several quick requests rapidly from the same browser → the 4th one gets rate-limited
- [ ] Admin login with a non-admin account → rejected
- [ ] Trigger `/api/cron/cleanup-quick-users` manually a day after creating a quick user with a
      backdated `expiresAt` (or wait 15 real days) → confirm they're gone
- [ ] Trigger `/api/cron/nudge-non-donors` manually → confirm supporters not nudged in 30 days
      receive the email and `lastNudgedAt` updates

---

## Setup Instructions

### 1. Create a Firebase project
Go to [console.firebase.google.com](https://console.firebase.google.com), create a **new**
project, enable **Authentication → Sign-in method → Email/Password** and **Google**, and create a
**Firestore database** (start in production mode — the rules in this repo replace the defaults).

### 2. Configure environment variables
```bash
cp .env.example .env.local
```
Fill in every value. See the comments inside `.env.example` for exactly where each one comes from:
- Firebase **client** config → Firebase Console → Project Settings → General → "Your apps" → SDK
  setup and config (safe to expose to the browser, `NEXT_PUBLIC_` prefix).
- Firebase **Admin** SDK credentials → Project Settings → Service Accounts → Generate new private
  key → copy the three fields from the downloaded JSON. **Server-only, never expose these.**
- **Resend** API key → sign up at resend.com (free, no card at this scale) → API Keys.
- **`CRON_SECRET`** → any long random string you generate yourself (e.g. `openssl rand -hex 32`) —
  set the *same* value in Vercel's environment variables later.

Full reference table: [Environment Variables Reference](#environment-variables-reference).

### 3. Install dependencies and run locally
```bash
npm install
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### 4. Deploy Firestore rules and indexes
```bash
npm install -g firebase-tools
firebase login
firebase use --add   # select your new project
firebase deploy --only firestore:rules,firestore:indexes
```
**The indexes step matters.** Several queries combine a `where()` filter with an `orderBy()` on a
different field (a donor's donation history, a recipient's own requests, the district-filtered
homepage feed, the active-incident banner) — Firestore cannot serve these from its automatic
single-field indexes and needs the composite indexes in `firestore.indexes.json` deployed first, or
those specific queries will throw at runtime. (Pure equality-only queries — e.g. the donor-matching
lookup in `lib/donor-matching.ts` — don't need this; Firestore merges single-field indexes for
those automatically.)

### 5. Bootstrap your own admin account
```bash
node scripts/set-admin-claim.js you@example.com
```
Requires `scripts/serviceAccountKey.json` — the **same** Firebase service-account file used for
the Admin SDK env vars in step 2. See the comments at the top of that script for exact steps. That
email must already have signed up through the normal app flow (or been created in the Firebase
Console) before you run this. Sign out and back in afterward for the claim to take effect.

### 6. Deploy to Vercel
- Push this repository to GitHub, then import it into Vercel.
- Add **every** variable from `.env.local` to Vercel's Project Settings → Environment Variables,
  including the server-only ones (Vercel keeps these private — they are never sent to the browser).
- Vercel automatically picks up `vercel.json` and schedules the two cron jobs — no extra
  configuration needed.
- Test a cron job manually before its schedule fires:
  ```bash
  curl -H "Authorization: Bearer YOUR_CRON_SECRET" https://your-app.vercel.app/api/cron/cleanup-quick-users
  ```

---

## Project Structure

```
app/
  page.tsx                          Homepage — live stats, feeds, quick actions, incident banner
  layout.tsx                        Root layout, providers, global styles
  globals.css                       Global Tailwind styles
  dashboard/page.tsx                Role-based dashboard router (donor/recipient/hospital)
  incident/page.tsx                 Live emergency-mode view + accept-donation flow
  quickuser/page.tsx                Standalone quick-user view
  profile/
    edit/page.tsx                   Edit own profile
    appearance/page.tsx             Theme settings
  auth/
    signup/page.tsx                 All 3 sign-up methods
    login/page.tsx                  All 3 login methods
    forgot-password/page.tsx        Password reset request
    verify-email/page.tsx           Email-link verification waiting/handling screen
  admin/
    login/page.tsx                  Admin sign-in
    page.tsx                        Admin console (incidents, requests, verification, donations, users)
  legal/
    terms/page.tsx                  Draft Terms of Service
    privacy/page.tsx                Draft Privacy Policy
  firebase/config.js                Firebase CLIENT SDK initialization (browser-safe)
  api/
    auth/
      send-otp/route.ts             POST — signup step 1 (validate + email OTP)
      verify-otp/route.ts           POST — signup step 2 (verify + create account)
      send-login-otp/route.ts       POST — login OTP for existing passwordless accounts
      verify-login-otp/route.ts     POST — verify login OTP, return custom token
    admin/
      verify-user/route.ts          POST — admin-only, marks WhatsApp verification complete
      confirm-donation/route.ts     POST — admin-only, confirms donation + sets rest period
    cron/
      cleanup-quick-users/route.ts  GET — scheduled daily, deletes expired quick users
      nudge-non-donors/route.ts     GET — scheduled weekly, supporter nudge emails
    notify-request/route.ts         POST — triggers donor-matching for a client-created request
    quick-register/route.ts         POST — rate-limited, unauthenticated donor registration
    quick-request/route.ts          POST — rate-limited, unauthenticated blood request + notify

components/
  donor-dashboard.tsx               Donor role dashboard
  recipient-dashboard.tsx           Recipient role dashboard (incl. "Find Donors")
  hospital-dashboard.tsx            Hospital role dashboard (requests/incidents/responses tabs)
  auth-guard.tsx                    Route protection for the regular auth flow
  admin-guard.tsx                   Route protection for /admin (custom-claim based)
  quick-register-modal.tsx / .css   Quick (no-login) donor registration UI
  quick-request-modal.tsx / .css    Quick (no-login) blood request UI
  request-details-modal.tsx         Request detail view
  bloo-group-details-modal.tsx      Blood-type compatibility reference
  LocationSelector.jsx / .css       Division/district/upazila cascading picker
  LocationFilter.jsx / .css         Homepage location filter
  HospitalSelector.tsx              Hospital picker
  DonorsList.jsx                    Public donor list
  BloodRequest.jsx / BloodRequestsList.jsx   Public request list
  SignUp.jsx / .css                 (legacy/alternate signup UI component)
  providers.tsx                     App-level context provider(s)
  theme-provider.tsx                Light/dark theme provider
  ui/                               Full shadcn/ui component set (Radix-based primitives)

lib/
  firebase-admin.ts     Server-only Firebase Admin SDK singleton (needs 3 env vars)
  email.ts               Resend wrapper + every email template
  otp.ts                 Hashed OTP generation/verification, 10-min TTL, 5-attempt cap
  rate-limit.ts          Server-enforced per-device rate limiting (Firestore transaction)
  donor-matching.ts      Finds + emails donors matching a new request, tiered outreach
  donor-eligibility.ts   Rest-period calculation (DEFAULT_REST_PERIOD_DAYS = 90)
  location-match.ts      Sub-district/district/division proximity tiering
  admin-auth.ts          Verifies admin API requests via Firebase ID token + custom claim
  security.ts             Input sanitization, error-message mapping, client-side UX cooldown helpers
  utils.ts                `cn()` Tailwind class-merging helper

hooks/
  use-toast.ts            Toast notification hook (shadcn/ui pattern)
  use-mobile.tsx           Responsive breakpoint hook

scripts/
  set-admin-claim.js      One-time local script to grant yourself the `admin` custom claim

firestore.rules            Database security rules — deploy separately (see Setup step 4)
firestore.indexes.json     Composite indexes required by several where()+orderBy() queries
firebase.json               Points the Firebase CLI at the two files above
vercel.json                  Cron job schedule (see Cron Jobs section)
components.json              shadcn/ui configuration
.env.example                  Every required environment variable, with sourcing instructions
Screenshots/                   Reference screenshots (not used by the app at runtime)
```

---

## Environment Variables Reference

All of these live in `.env.local` locally and in Vercel's Project Settings → Environment Variables
in production. See `.env.example` for the authoritative, always-up-to-date copy with inline
sourcing instructions — the table below is a quick-reference summary.

| Variable | Exposed to browser? | Purpose |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Yes | Firebase client SDK config |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Yes | Firebase client SDK config |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Yes | Firebase client SDK config |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Yes | Firebase client SDK config |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Yes | Firebase client SDK config |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Yes | Firebase client SDK config |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | Yes | Firebase client SDK config (Analytics, optional) |
| `FIREBASE_PROJECT_ID` | **No — server only** | Firebase Admin SDK credential |
| `FIREBASE_CLIENT_EMAIL` | **No — server only** | Firebase Admin SDK credential |
| `FIREBASE_PRIVATE_KEY` | **No — server only** | Firebase Admin SDK credential (keep the quotes and `\n` escapes exactly as in the downloaded JSON) |
| `RESEND_API_KEY` | **No — server only** | Sends every transactional/notification email |
| `RESEND_FROM_EMAIL` | **No — server only** | Sender identity; must be a domain verified in Resend, or the sandbox default while developing |
| `CRON_SECRET` | **No — server only** | Shared secret Vercel sends as a Bearer token to authenticate its own scheduled cron requests |

---

## Roadmap

In the order a new team should probably tackle them:

1. **Run the manual test checklist** above with real data against a live Firebase project — this
   comes before any new feature work.
2. **Legal review** of the Terms/Privacy pages for your actual jurisdiction, especially around
   health-adjacent personal data.
3. **Line up a real emergency coordinator phone number** for the `/incident` page's "Call
   Emergency Coordinator" button.
4. **Automated tests**: start with unit tests for the pure logic in `lib/` (`donor-eligibility.ts`,
   `location-match.ts` are the easiest, highest-value targets), then integration/E2E coverage
   (Playwright or Cypress) for the flows in the manual checklist.
5. **If the pilot goes well and you outgrow the 5-recipient WhatsApp test cap**: complete Meta's
   WhatsApp Business verification, then build the Cloud API integration for automated (not
   admin-in-the-loop) verification and notifications. This is genuine backend integration work,
   not a config toggle.
6. **If you're ready to attach a billing card**: Firebase Phone Auth (SMS OTP) is a more airtight
   identity-verification method than WhatsApp.
7. **A real, clinically-reviewed blood-type compatibility matrix** for donor matching, built and
   verified against an actual medical source rather than assumed — replacing the current
   exact-match-only behavior.
8. **Convert the remaining `.jsx` components to `.tsx`** and normalize the `name`/`fullName` and
   `phone`/`phoneNumber` field inconsistencies between quick and registered users, for long-term
   maintainability.
9. **Clean up remaining `any` types** for stronger compile-time guarantees.

---

## Glossary

- **Quick user / quick request** — an entry created without a Firebase Auth account, via
  `/api/quick-register` or `/api/quick-request`. Public, rate-limited, auto-expiring (users only).
- **Registered user** — a full account created via one of the three sign-up methods, with a
  Firebase Auth UID as its Firestore document ID.
- **Supporter** — an engagement tier for people who want to help but aren't registering as an
  active donor; only contacted for `"Critical"` requests plus an occasional opt-out-able nudge.
- **Rest period** — the time after a confirmed donation during which a donor is excluded from new
  request matching (`eligibleAgainAt`). Default 90 days — see [Design
  Decisions](#design-decisions-that-need-your-judgment).
- **Proximity tier** — one of `same_subdistrict`, `same_district`, `same_division`, `other`; the
  administrative-hierarchy-based "closeness" ranking used for matching and the "Find Donors"
  search (`lib/location-match.ts`).
- **Incident** — an admin/hospital-declared emergency-mode event that activates `/incident` and
  the homepage banner for everyone.
- **Custom claim** — a Firebase Auth mechanism for attaching arbitrary trusted metadata (here,
  `admin: true`) to a user's ID token, checked both client-side (UX) and server-side (real
  enforcement, in both API routes and Firestore rules).

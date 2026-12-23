# Daily opportunity digest (cron email) — design

## Intent

A client investor (anehzat@eronka.com) asked for "development opportunities in these suburbs: minimum 3 bedroom
opportunities that I can build with template design". Instead of them searching the app, a daily email lists every
for-sale lot in four suburbs where an NSW Housing Pattern Book design with 3+ bedroom homes fits. Trong is copied to
check the feature behaves correctly.

## Decisions (from the conversation)

- Suburbs: Marrickville 2204, Dulwich Hill 2203, Petersham 2049, Leichhardt 2040.
- Recipients: anehzat@eronka.com and trong@eronka.com.
- Schedule: once a day at 08:00 Sydney time (DST-aware). One digest is sent right after the first deploy.
- "3 bedroom" means the homes **to be built** from the template, not the existing house.
- Approach: Lambda + EventBridge Scheduler + SES inside the `n3x7-api` stack.

## Calls made by Claude (correct any of these)

1. **Bedroom rule:** a design counts when it offers a 3+ bedroom option (upper bound of its range ≥ 3). The email shows
   only the 3+ part of the range, e.g. Semis 02 "2-4" is shown as "3-4 bed". Designs that top out below 3 are excluded.
   Today every Pattern Book design reaches 3, so the rule matters mostly for display, and it guards future data.
2. **What "can build" means:** a listing qualifies when at least one design fits the lot (Step 1 of "What you can
   build", `buildablePatterns`) **with no caveat**, i.e. not dimmed by zoning or by "only in LMR/TOD". Unknown land
   size cannot qualify. Unknown frontage still qualifies but is marked "frontage not checked".
3. **Step 2 restrictions** (heritage, flood, bushfire…) do not exclude a listing. They are shown as flags next to it.
4. **Content each day:** the full list of qualifying listings, with listings first seen today marked **NEW**. Seen IDs
   live in a new DynamoDB table.
5. **Counts table at the top:** per suburb, the number of Cotality for-sale listings searched and the number that
   qualify.
6. **Cotality display rules:** the email carries the Cotality logo and the disclaimers text, same as the app.
7. **App UI:** "What you can build" shows bedrooms the same way (3+ part only) and drops designs below 3, so the app and
   the email agree. (User said the current "from 2" display is wrong.)
8. **Failures:** if the run fails (Cotality, ArcGIS, SES), the Lambda logs the error and sends a short "digest failed"
   email to trong@eronka.com only.

## Goals / non-goals

- Goal: an accurate daily email the investor can act on, built from the same rules the app shows.
- Non-goal: configurable suburbs or recipients from the UI, unsubscribe flow, per-user digests.
- Anti-goal: listing a lot as buildable when the app's "What you can build" would say it is not.

## Approaches considered

- **A. Lambda + EventBridge Scheduler + SES in `n3x7-api` (chosen).** Cotality creds stay in Secrets Manager; the
  scheduler supports `Australia/Sydney` timezone; reuses the existing deploy script.
- B. GitHub Actions scheduled workflow: needs Cotality and AWS creds in GitHub, cron is UTC only (DST drift). Rejected.
- C. Run from a laptop: not reliable. Rejected.

## Design

- **New function** `n3x7-digest` (same `api/` package, second esbuild entry `src/digest.ts`), timeout ~10 min,
  triggered by `AWS::Scheduler::Schedule` `cron(0 8 * * ? *)`, timezone `Australia/Sydney`.
- **Config** via env (set in `template.yaml`): `DIGEST_SUBURBS` (the four "Name Postcode" strings), `DIGEST_TO`,
  `DIGEST_FROM` (trong@eronka.com), `DIGEST_ALERT_TO` (trong@eronka.com), `SEEN_TABLE`.
- **Listings:** for each suburb, `suggestLocality` then `searchForSale` with client credentials (`dataAuth` ignored —
  there is no user), types HOUSE and LAND, `minLandArea` = smallest Pattern Book minimum to skip lots that cannot fit,
  paging 20 at a time until exhausted. The unfiltered total per suburb feeds the counts table.
- **Per listing** (limited concurrency, ~4 at a time, to be polite to NSW ArcGIS):
  - planning area via `fetchPlanningArea` with a Node PNG centre-alpha decoder injected (the browser one uses canvas);
  - frontage via `lib/frontage.ts`; zoning and restrictions via `fetchSiteChecks`;
  - `buildablePatterns(lot, area, zoning)` then the bedroom rule.
  - Shared logic is imported from `lib/` so app and email cannot drift.
- **Seen store:** DynamoDB `n3x7-digest-seen`, key `propertyId`, attribute `firstSeen` (date). NEW = firstSeen is today.
- **Email:** SES `SendEmail`, HTML + plain-text parts. Sections: counts table; qualifying listings grouped by suburb
  (address, price text, land size, frontage, LMR/TOD/outside, designs with "3-4 bed" and dwellings, Step 2 flags, link);
  Cotality logo and disclaimers footer.
- **SES:** sandbox for now; verify the identities trong@eronka.com and anehzat@eronka.com (each must click AWS's
  verification email). No DNS change needed.
- **First send:** `api/send-digest.sh` runs `aws lambda invoke` on `n3x7-digest`; run it once right after deploy.

## Left to the builder

- Exact HTML layout of the email (keep it simple, table-based, readable in Gmail).
- Whether the listing link goes to an app deep link or only shows the address, depending on what routes exist.
- Choice of PNG decoder (small dependency such as `pngjs`, or `node:zlib` with a minimal decoder).

## Tests

Unit tests (node --test) for: the bedroom rule and its display, qualification (caveat, unknown land/frontage), the NEW
logic across two runs (stale state), paging stop condition, oversized result sets, email rendering of the counts
table and an empty day ("no qualifying listings today").

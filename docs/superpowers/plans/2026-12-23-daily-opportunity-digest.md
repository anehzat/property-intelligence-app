# Daily Opportunity Digest Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A daily 08:00 Sydney email listing for-sale lots in four suburbs where a Pattern Book design with 3+ bedroom homes fits, plus the same 3+ bedroom rule in the app's "What you can build".

**Architecture:** A second Lambda (`n3x7-digest`) in the `api/` package and `n3x7-api` stack, triggered by EventBridge Scheduler. It pages Cotality for-sale search per suburb, runs the shared `lib/` checks (planning area, frontage, site checks, `buildablePatterns`) per listing, records first-seen dates in DynamoDB and sends an HTML + text email through SES.

**Tech Stack:** TypeScript, Node 22 Lambda (esbuild bundle), AWS SAM/CloudFormation, EventBridge Scheduler, SES v2, DynamoDB, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-23-daily-opportunity-digest-design.md`

## Global Constraints

- Suburbs: `Marrickville NSW 2204`, `Dulwich Hill NSW 2203`, `Petersham NSW 2049`, `Leichhardt NSW 2040`.
- To: `anehzat@eronka.com,trong@eronka.com`. From: `trong@eronka.com`. Failure alerts to: `trong@eronka.com` only.
- Schedule: `cron(0 8 * * ? *)`, `ScheduleExpressionTimezone: Australia/Sydney`.
- Cotality: client credentials only (ignore `dataAuth`), page size 20 (fixed in `filterParams`), types `HOUSE,LAND`.
- Bedroom rule: a design counts when the upper bound of `bedrooms` ≥ 3; display only the ≥3 part ("2-4" → "3-4", "1-3" → "3", "Studio-4" → "3-4").
- Qualifies: at least one `PatternFit` with `caveat === null` and passing the bedroom rule. Land size unknown → not qualified. Frontage unknown → qualifies, labelled "frontage not checked". Step 2 restrictions never exclude.
- NEW = `firstSeen` equals today's Sydney date (`YYYY-MM-DD`, `Australia/Sydney`).
- Email carries a PNG Cotality logo (Gmail does not render SVG) and the disclaimers from `loadLegal`.
- Code imported from `lib/` must keep `import type` for local types and `.ts` runtime imports (CLAUDE.md test rule).
- Concurrency to NSW ArcGIS: at most 4 listings evaluated at once.
- Work on branch `feat/daily-digest`. Stage only files this plan touches (the user has unrelated changes: `CLAUDE.md`, `.env.local.bak`, `next-env.d.ts`, `tsconfig.tsbuildinfo`).

## Review Focus

- A suburb whose locality lookup or search fails mid-run: the digest should still send for the other suburbs and show that suburb as "could not be searched", not abort the whole email. → Task 5 test `collectAll keeps other suburbs when one fails`.
- NSW ArcGIS failing for one listing (timeout/403): that listing is reported with "checks failed" and is not silently qualified or dropped. → Task 4 test `site checks failure marks listing unchecked`.
- A day with zero qualifying listings: email still sends with the counts table and "No qualifying listings today". → Task 7 test `renders empty day`.
- Running twice on the same day (manual first send then 08:00): listings first seen today stay NEW in both emails; nothing is NEW twice across days. → Task 6 test `same-day rerun keeps NEW, next day clears it`.
- Addresses/agency names with `&`, `<`, quotes: HTML escaped. → Task 7 test `escapes html in listing fields`.

---

### Task 1: Bedroom rule in `lib/pattern-book.ts`

**Files:**
- Modify: `lib/pattern-book.ts`
- Test: `lib/pattern-book.test.ts`

**Interfaces:**
- Produces: `bedroomBounds(label: string): Range` (Studio/0 → 0); `offersThreeBed(p: PatternDesign): boolean`; `threeBedLabel(p: PatternDesign): string | null` (null when it doesn't offer 3+).

- [ ] **Step 1: Failing tests** in `lib/pattern-book.test.ts`:
  - `bedroomBounds("2-4")` → `{min:2,max:4}`; `"Studio-4"` → `{0,4}`; `"0-3"` → `{0,3}`; `"3"` → `{3,3}`.
  - `threeBedLabel` for Semis 02 → `"3-4"`, Row Homes 01 ("2-3") → `"3"`, Manor Homes 01 ("1-3") → `"3"`, Semis 01 → `"3-4"`, a fake design with `"1-2"` → `null`.
  - `patterns.every(offersThreeBed)` is true (guards today's data).
- [ ] **Step 2:** `node --test lib/pattern-book.test.ts` → FAIL (not exported).
- [ ] **Step 3:** Implement the three functions next to `formatRange`. Label format: `min===max ? "3" : "3-<max>"`.
- [ ] **Step 4:** `node --test lib/pattern-book.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat: 3+ bedroom rule for Pattern Book designs`.

### Task 2: App "What you can build" uses the rule

**Files:**
- Modify: `components/buildable-patterns.tsx` (fits at line ~74, metric row "Bedrooms" at ~344, summary line ~307)

**Interfaces:**
- Consumes: `offersThreeBed`, `threeBedLabel` (Task 1).

- [ ] **Step 1:** Filter `buildablePatterns(...)` result with `offersThreeBed(f.pattern)` before rendering and before `designsSummary`.
- [ ] **Step 2:** Bedrooms metric row shows `threeBedLabel(p)`; add `"3+ bed"` to the per-design summary line (`3-4 bed · 2 dwellings · …`).
- [ ] **Step 3:** `pnpm exec tsc --noEmit` → no new errors; `pnpm test` → PASS.
- [ ] **Step 4:** Browser check (`pnpm dev`, open a Marrickville live listing and a demo listing): Bedrooms show "3-4"/"3", no "2-…". If browser automation fails, record it in the PR's "Not visually verified" list.
- [ ] **Step 5:** Commit `feat: What you can build shows 3+ bedroom options only`.

### Task 3: Node PNG centre-alpha decoder

**Files:**
- Create: `api/src/png.ts`
- Test: `api/src/png.test.ts`

**Interfaces:**
- Produces: `pngCentreAlpha(buf: Uint8Array): number` (0–255). Used as `centreAlpha: async (blob) => pngCentreAlpha(new Uint8Array(await blob.arrayBuffer()))` for `fetchPlanningArea`.

- [ ] **Step 1: Failing tests.** A test helper encodes a 5×5 PNG with `node:zlib` `deflateSync` (IHDR/IDAT/IEND, CRC via `zlib.crc32`). Cases: RGBA (colour type 6) opaque centre → 255; transparent centre → 0; palette (type 3) with `tRNS` → alpha from tRNS; rows using filter types 1–4 (Sub, Up, Average, Paeth) decode correctly; non-PNG bytes throw.
- [ ] **Step 2:** `cd api && node --test src/png.test.ts` → FAIL.
- [ ] **Step 3:** Implement: parse chunks, concat IDAT, `inflateSync`, unfilter scanlines (8-bit depth only; throw on others), read pixel `(floor(w/2), floor(h/2))`. Types 6, 4 (gray+alpha), 3 (+tRNS; no tRNS → 255), 2/0 → 255.
- [ ] **Step 4:** PASS. Also one manual check: fetch a real `probeUrl` for a Marrickville LMR point with Node and confirm `> 0` (use a normal Chrome User-Agent — NSW returns 403 to HeadlessChrome).
- [ ] **Step 5:** Commit `feat(api): decode ArcGIS PNG centre alpha in Node`.

### Task 4: Evaluate one listing

**Files:**
- Create: `api/src/digest/evaluate.ts`
- Test: `api/src/digest/evaluate.test.ts`

**Interfaces:**
- Consumes: `LiveListing` (`api/src/types.ts`); `buildablePatterns`, `offersThreeBed`, `threeBedLabel` (`lib/pattern-book.ts`); `fetchPlanningArea` (`lib/planning-area.ts`); `fetchFrontage` (`lib/frontage.ts`); `fetchSiteChecks`, `verdict`, `type SiteChecks` (`lib/site-checks.ts`); `pngCentreAlpha` (Task 3).
- Produces:
  ```ts
  interface EvalDeps { area(lat:number,lng:number): Promise<PlanningArea>; frontage(lat:number,lng:number): Promise<number|null>; checks(lat:number,lng:number): Promise<SiteChecks> }
  interface DesignLine { name: string; variant: Variant; bedrooms: string; dwellings: string; url: string }
  interface Evaluation { listing: LiveListing; area: PlanningArea; frontage: number|null; designs: DesignLine[]; flags: string[]; checksFailed: boolean; qualifies: boolean }
  function evaluateListing(l: LiveListing, deps: EvalDeps): Promise<Evaluation>
  function nodeEvalDeps(fetchFn?: typeof fetch): EvalDeps   // real deps, Chrome UA header on every request
  function mapLimit<T,R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]>
  ```
- [ ] **Step 1: Failing tests** with stub deps:
  - 500 m² lot, LMR, R2 zoning, frontage 13 → qualifies, designs include Semis 01 `"3-4"`.
  - `landSize: null` → `qualifies: false`, `designs: []`.
  - frontage dep throws → frontage null, still qualifies on area, `flags` contains `"Frontage not checked"`.
  - `site checks failure marks listing unchecked`: checks dep rejects → `checksFailed: true`, `qualifies: false`.
  - zoning `["E4"]` → every fit has caveat → `qualifies: false`.
  - heritage `affected` → qualifies stays true, `flags` contains `"Heritage"`.
  - `mapLimit` never runs more than `limit` at once (counter test) and keeps order.
- [ ] **Step 2:** `cd api && node --test src/digest/evaluate.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Zoning = `checks.controls.zoning`; flags = `verdict(checks.restrictions).affected` labels (skip `easement`). Only fits with `caveat === null && offersThreeBed` become `designs`. `nodeEvalDeps` wraps fetch to add `User-Agent: Mozilla/5.0 … Chrome/…`.
- [ ] **Step 4:** PASS; `cd api && pnpm typecheck` passes (lib imports resolve).
- [ ] **Step 5:** Commit `feat(api): evaluate a listing for 3+ bed Pattern Book fits`.

### Task 5: Collect listings per suburb

**Files:**
- Create: `api/src/digest/collect.ts`
- Test: `api/src/digest/collect.test.ts`

**Interfaces:**
- Consumes: `CotalityClient` (`api/src/cotality.ts`), `mapSearch`, `parseLocality` (`api/src/map.ts`), `smallestMinimums` (`lib/pattern-book.ts`).
- Produces:
  ```ts
  interface SuburbResult { suburb: string; total: number; searched: LiveListing[]; error: string | null }
  function collectSuburb(client: CotalityClient, suburb: string, minLandArea: number): Promise<SuburbResult>
  function collectAll(client: CotalityClient, suburbs: string[]): Promise<SuburbResult[]>
  ```
  `total` = for-sale count with no type/land filter (one page-0 call); `searched` = all pages of `HOUSE,LAND` with `minLandArea = smallestMinimums("lmr").area`.
- [ ] **Step 1: Failing tests** with a fake client: pages until `page + 1 >= totalPages`; stops at a hard cap of 50 pages (oversized input); duplicate ids across pages are de-duplicated; `collectAll keeps other suburbs when one fails` (one suburb's `suggestLocality` rejects → `error` set, others filled).
- [ ] **Step 2:** FAIL. **Step 3:** Implement sequentially per suburb (API throttling 10 rps is for the HTTP API, but stay polite: no parallel Cotality calls). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(api): collect for-sale listings per digest suburb`.

### Task 6: First-seen store

**Files:**
- Create: `api/src/digest/seen.ts`
- Test: `api/src/digest/seen.test.ts`

**Interfaces:**
- Produces:
  ```ts
  interface SeenStore { getMany(ids: string[]): Promise<Map<string,string>>; putIfAbsent(id: string, date: string): Promise<void> }
  function sydneyDate(now: Date): string                          // "YYYY-MM-DD"
  function markSeen(ids: string[], today: string, store: SeenStore): Promise<Set<string>>  // ids NEW today
  function createDynamoSeenStore(table: string): SeenStore        // BatchGet in chunks of 100; PutItem with attribute_not_exists(propertyId)
  ```
- [ ] **Step 1: Failing tests** with an in-memory store: `same-day rerun keeps NEW, next day clears it`; `sydneyDate(new Date("2026-12-22T21:30:00Z"))` → `"2026-12-23"` (UTC vs Sydney); 250 ids → `getMany` called in chunks ≤ 100.
- [ ] **Step 2:** FAIL. **Step 3:** Implement (`Intl.DateTimeFormat("en-CA",{timeZone:"Australia/Sydney"})`). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(api): remember when a digest listing was first seen`.

### Task 7: Render the email

**Files:**
- Create: `api/src/digest/render.ts`, `public/cotality-logo.png` (render `public/cotality-logo.svg` to PNG at 2×, ~240 px wide; the cream logo needs a dark header band in the email)
- Test: `api/src/digest/render.test.ts`

**Interfaces:**
- Consumes: `SuburbResult` (Task 5), `Evaluation` (Task 4), `LegalSection` (`api/src/legal.ts`).
- Produces: `renderDigest(input: { date: string; suburbs: SuburbResult[]; evaluations: Evaluation[]; newIds: Set<string>; legal: LegalSection[]; logoUrl: string }): { subject: string; html: string; text: string }`
  - Subject: `N3X7 opportunities · <date> · <n> lots (<k> new)`.
  - Counts table columns: Suburb | Cotality for sale | Qualifying (suburb with `error` shows "could not be searched").
  - Per suburb, qualifying listings (NEW first, then price ascending, unknown price last): address, `priceLabel`, land m², frontage m or "frontage not checked", LMR/TOD/Outside, design lines `Semis 01 · 3-4 bed · 2 dwellings` linking to the Pattern Book page, flags.
  - Footer: logo + each legal section title and paragraphs.
- [ ] **Step 1: Failing tests:** counts table values; NEW badge only for ids in `newIds`; `renders empty day` ("No qualifying listings today" + counts still shown); `escapes html in listing fields` (`A & B <Agency>` → `A &amp; B &lt;Agency&gt;`); text part contains every qualifying address; legal titles present.
- [ ] **Step 2:** FAIL. **Step 3:** Implement with inline-styled tables (Gmail strips `<style>`). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(api): render the daily digest email`.

### Task 8: Digest handler, infra and send script

**Files:**
- Create: `api/src/digest.ts`, `api/src/digest/run.ts`, `api/src/digest/run.test.ts`, `api/send-digest.sh`
- Modify: `api/package.json` (build script adds `src/digest.ts` → `dist/digest.mjs`; add devDependency `@aws-sdk/client-sesv2` pinned to `3.1156.0`), `api/template.yaml`, `api/handler.ts` only if `loadCreds`/`loadSecret` must be extracted to a shared `api/src/secret.ts` (do so rather than duplicate), `api/deploy-prod.sh` (print the send-digest command), `CLAUDE.md` (one bullet: digest, schedule, recipients, SES sandbox)

**Interfaces:**
- Consumes: Tasks 4–7.
- Produces:
  ```ts
  interface RunDeps { client: CotalityClient; evalDeps: EvalDeps; seen: SeenStore; legal(): Promise<LegalSection[]>; send(msg: {to: string[]; subject: string; html: string; text: string}): Promise<void>; now(): Date; config: { suburbs: string[]; to: string[]; alertTo: string[]; logoUrl: string } }
  function runDigest(deps: RunDeps): Promise<{ sent: number; qualifying: number }>
  export async function handler(): Promise<{ sent: number; qualifying: number }>   // api/src/digest.ts
  ```
- [ ] **Step 1: Failing tests** for `runDigest` with fakes: sends one email to both recipients; when collection throws entirely, sends an alert to `alertTo` only and rethrows; legal failure falls back (use `loadLegal`, which already falls back).
- [ ] **Step 2:** FAIL. **Step 3:** Implement `runDigest`, then `digest.ts` wiring real deps (`createCotality(loadCreds)`, `nodeEvalDeps()`, `createDynamoSeenStore(SEEN_TABLE)`, SESv2 `SendEmailCommand` from `DIGEST_FROM`). **Step 4:** PASS; `cd api && pnpm test && pnpm typecheck && pnpm build` → `dist/handler.mjs` and `dist/digest.mjs` exist.
- [ ] **Step 5: Template** — add:
  - `DigestSeen` table `n3x7-digest-seen` (PAY_PER_REQUEST, hash `propertyId` S, SSE, Retain).
  - `DigestLogGroup` `/aws/lambda/n3x7-digest` (30 days).
  - `DigestFunction` `n3x7-digest`, handler `digest.handler`, nodejs22.x arm64, 512 MB, Timeout 600; env `SECRET_ID`, `SEEN_TABLE`, `DIGEST_SUBURBS` (`;`-separated), `DIGEST_TO`, `DIGEST_FROM`, `DIGEST_ALERT_TO`, `DIGEST_LOGO_URL=https://next.eronka.com/cotality-logo.png`; policies: secret read, `dynamodb:BatchGetItem,PutItem` on the table, `ses:SendEmail` on `arn:aws:ses:${Region}:${Account}:identity/*`.
  - `DigestScheduleRole` (trust `scheduler.amazonaws.com`, `lambda:InvokeFunction` on the function) and `DigestSchedule` (`AWS::Scheduler::Schedule`, expression and timezone from Global Constraints, `FlexibleTimeWindow: OFF`, `RetryPolicy: MaximumRetryAttempts 0` so a failed run doesn't double-send).
  - Validate: `aws cloudformation validate-template` (or `sam validate`) passes.
- [ ] **Step 6:** `api/send-digest.sh`: `aws lambda invoke --function-name n3x7-digest --profile n3x7 --region ap-southeast-2 --cli-read-timeout 700 out.json` then print the result; confirm prompt like `deploy-prod.sh`.
- [ ] **Step 7:** Commit `feat(api): daily digest Lambda, schedule and SES`.

### Task 9: Deploy and first send (with the user)

- [ ] **Step 1:** User verifies SES identities: `aws sesv2 create-email-identity --email-identity trong@eronka.com` and `anehzat@eronka.com` (`--profile n3x7 --region ap-southeast-2`); both click the AWS link. Confirm `VerifiedForSendingStatus: true` with `aws sesv2 get-email-identity`.
- [ ] **Step 2:** Deploy the front end (`./deploy-prod.sh`) so `cotality-logo.png` and the UI change are live, then `./api/deploy-prod.sh`.
- [ ] **Step 3:** `./api/send-digest.sh`; check `aws logs tail /aws/lambda/n3x7-digest`; both inboxes receive the email; spot-check two qualifying listings against the app's "What you can build".
- [ ] **Step 4:** `aws scheduler get-schedule --name <name>` shows the 08:00 Australia/Sydney expression.
- [ ] **Step 5:** Open PR (gh account `trong-eronka`), with a "Not visually verified" list if any browser/email check was skipped.

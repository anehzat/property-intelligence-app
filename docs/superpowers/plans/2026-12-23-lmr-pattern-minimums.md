# LMR vs outside-LMR Pattern Book minimums Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "What you can build" uses each Pattern Book design's inside-LMR/TOD or outside-LMR lot minimums, based on where the lot actually is, and dims designs the zoning may not allow.

**Architecture:** A new pure-ish module `lib/planning-area.ts` probes the NSW LMR `export` image at the lot (one probe for LMR layer 4, one for TOD layers 2+3) and returns `lmr | tod | outside | unknown`. `lib/pattern-book.ts` stores two minimum sets per design and decides fit plus a dimming caveat from area and zoning. `components/buildable-patterns.tsx` renders it; `live-drawer.tsx` and `property-drawer.tsx` supply the area.

**Tech Stack:** Next.js 16 static export, React 19, TypeScript, Node built-in test runner (`node --test`, native TS).

**Spec:** `docs/superpowers/specs/2026-12-23-lmr-pattern-minimums-design.md`

## Global Constraints

- No backend changes; everything runs in the browser (static export, v0-editable plain files).
- Tests import only `import type` for local types; runtime imports use `.ts` extensions.
- `pnpm build` skips type errors: type-check with `pnpm exec tsc --noEmit`.
- Never overstate: unknown area → outside-LMR minimums + "Couldn't check LMR/TOD area, showing outside-LMR minimums".
- Copy (exact): "In LMR housing area" / "In TOD area" / "Outside LMR and TOD" / "Couldn't check LMR/TOD area"; caveats "Needs zoning that permits apartments (R3/R4)" and "Only if the council LEP permits multi-dwelling housing".
- NSW firewall 403s a `HeadlessChrome` UA; browser checks need a normal Chrome UA.
- Commit only the files each task touches (the user has unrelated changes in `CLAUDE.md`, `.env.local.bak`, `next-env.d.ts`, `tsconfig.tsbuildinfo`).

## Decisions made here (not in the spec)

- **TOD wins over LMR** when both probes hit: `tod` is reported. Both count as "inside" for minimums.
- **Mid-rise in R2 inside LMR is dimmed too.** LMR allows apartments only in R3/R4; TOD allows them in R1–R4, so inside TOD mid-rise is never dimmed. Rule: mid-rise is dimmed unless (area is `tod`) or (zoning has an R3/R4 zone).
- **Zoning unknown** (site checks loading or failed) counts as "not R3/R4" and "possibly R2", so outside-LMR multi-dwelling and mid-rise designs stay dimmed. Never overstate.
- Fit checks the smallest option (`.min`) of the chosen set, as today. Corner/rear-lane width is shown, not applied.

## Review Focus

1. **Lot on an LMR/TOD boundary.** The probe samples the point at the lot's lat/lng, which may sit just across a line from most of the lot. Expected: the area the point shows on the map. Pinned by the probe test using the centre pixel (Task 1).
2. **Probe image fails to load or decode (network, 403, CORS).** Expected: `unknown`, never `outside` silently. Pinned in Task 1.
3. **Multiple zones on one lot** (e.g. `["R2 …", "R3 …"]`). Expected: R3/R4 present → apartments not dimmed. Pinned in Task 2.
4. **Listing switch while a probe is in flight.** Expected: the old listing's result never shows on the new one. Pinned in Task 4 by the cancel flag in the hook (same pattern as `useSiteChecks`).
5. **A PDF with only one set of minimums.** Expected: both sets equal, with a code comment saying so. Pinned by the data test in Task 2 (every design has both sets with sane ranges).

---

### Task 1: Planning-area probe

**Files:**
- Create: `lib/planning-area.ts`
- Test: `lib/planning-area.test.ts`

**Interfaces:**
- Consumes: `buildExportUrl(bbox, width, height, layerIds)` and `LMR_MAPSERVER` from `lib/arcgis.ts`.
- Produces:
  - `export type PlanningArea = "lmr" | "tod" | "outside" | "unknown"`
  - `export function probeUrl(lat: number, lng: number, layerIds: number[]): string`: a 5×5 px export of a bbox ±0.00002° around the point.
  - `export function classifyArea(lmr: boolean | null, tod: boolean | null): PlanningArea`
  - `export async function fetchPlanningArea(lat: number, lng: number, deps?: { fetchFn?: typeof fetch; centreAlpha?: (blob: Blob) => Promise<number> }): Promise<PlanningArea>`
  - `export function planningAreaFor(lat: number, lng: number): Promise<PlanningArea>`: cached per `lat.toFixed(6),lng.toFixed(6)` like `siteChecksFor`. Cache only non-`unknown` results.
  - `export function areaFromFlags(p: { lmr: boolean; tod: boolean }): PlanningArea`: `tod` wins, else `lmr`, else `outside`.

- [ ] **Step 1: Write the failing tests**

```ts
test("probeUrl asks the LMR export for a tiny image centred on the point", () => {
  const u = new URL(probeUrl(-33.9105, 151.1545, [4]))
  assert.equal(`${u.origin}${u.pathname}`, `${LMR_MAPSERVER}/export`)
  assert.equal(u.searchParams.get("size"), "5,5")
  assert.equal(u.searchParams.get("layers"), "show:4")
  const [w, s, e, n] = u.searchParams.get("bbox")!.split(",").map(Number)
  assert.ok(w < 151.1545 && e > 151.1545 && s < -33.9105 && n > -33.9105)
})
test("classifyArea: tod beats lmr; any failed probe with no hit is unknown", () => {
  assert.equal(classifyArea(true, true), "tod")
  assert.equal(classifyArea(true, false), "lmr")
  assert.equal(classifyArea(false, false), "outside")
  assert.equal(classifyArea(null, false), "unknown")
  assert.equal(classifyArea(true, null), "lmr")
  assert.equal(classifyArea(null, true), "tod")
})
test("fetchPlanningArea: opaque centre pixel on the LMR probe → lmr", async () => {
  const fetchFn = (async (url: string) => new Response(url.includes("show%3A4") ? "L" : "T")) as typeof fetch
  const centreAlpha = async (b: Blob) => ((await b.text()) === "L" ? 255 : 0)
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn, centreAlpha }), "lmr")
})
test("fetchPlanningArea: HTTP error or decode failure → unknown", async () => {
  const fetchFn = (async () => new Response("x", { status: 403 })) as typeof fetch
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn, centreAlpha: async () => 0 }), "unknown")
  const ok = (async () => new Response("x")) as typeof fetch
  const boom = async () => { throw new Error("decode") }
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn: ok, centreAlpha: boom }), "unknown")
})
test("areaFromFlags", () => {
  assert.equal(areaFromFlags({ lmr: true, tod: true }), "tod")
  assert.equal(areaFromFlags({ lmr: true, tod: false }), "lmr")
  assert.equal(areaFromFlags({ lmr: false, tod: false }), "outside")
})
```

(Check how `buildExportUrl` encodes `layers`, and match the `url.includes` check to it.)

- [ ] **Step 2: Run `node --test lib/planning-area.test.ts`.** Expected: FAIL (module not found).

- [ ] **Step 3: Implement.** Each probe means: fetch → `!ok` → `null`; else `centreAlpha(blob) > 0`; any throw → `null`. Run both probes with `Promise.all`. The default `centreAlpha` is `createImageBitmap(blob)` → `OffscreenCanvas(5,5)` → `getImageData(2,2,1,1).data[3]`. It is browser-only, so tests always inject it.

- [ ] **Step 4: Run `node --test lib/planning-area.test.ts`.** Expected: PASS.

- [ ] **Step 5: Live sanity check.** In Chrome (normal UA) on `pnpm dev`, run `planningAreaFor` for 6 David St's lat/lng (from the live listing) and for one demo listing flagged `lmr: true` in `lib/mock-data.ts`. Expected: `outside` and `lmr`. If canvas reads are blocked (tainted), stop and report it; don't fall back silently.

- [ ] **Step 6: Commit** `lib/planning-area.ts lib/planning-area.test.ts` with "feat: detect LMR/TOD area for a point from the NSW export image".

### Task 2: Two minimum sets per design, with area- and zoning-aware fit

**Files:**
- Modify: `lib/pattern-book.ts`
- Test: `lib/pattern-book.test.ts`

**Interfaces:**
- Consumes: `type PlanningArea` from Task 1 (`import type`).
- Produces:
  - `export interface MinSet { lotArea: Range; lotWidth: Range; cornerWidth?: number }`. Low-rise ranges are per dwelling count (Row Homes 01 LMR `lotArea: r(360, 425)` = 3 dwellings at 360, 4 at 425). Mid-rise ranges are smallest to largest option.
  - `PatternDesign` loses `minLotArea`/`minLotWidth` and gains `minimums: { lmr: MinSet; outside: MinSet }`.
  - `export function minimumsFor(p: PatternDesign, area: PlanningArea): MinSet`: `lmr`/`tod` → `lmr`, else `outside`.
  - `export function caveatFor(p: PatternDesign, area: PlanningArea, zoning: string[] | null): string | null`
  - `buildablePatterns(lot: Lot, area: PlanningArea, zoning: string[] | null, all = patterns): PatternFit[]`. `PatternFit` gains `minimums: MinSet` and `caveat: string | null`. Sort: undimmed first, then the existing order.
  - `export function smallestMinimums(area: PlanningArea): { area: number; width: number }`

- [ ] **Step 1: Collect the data.** For each of the 17 designs, open its page (`url` in `patterns`), download the PDF, and read the "Low- and mid-rise housing areas" and "Sites outside low- and mid-rise housing areas" blocks (Requirements and adaptations). Record area, width, and corner/rear-lane width per set. Keep the existing key metrics (dwellings, FSR, etc.) unchanged. Where a PDF gives one set only, use it for both and add `// PDF gives one set; used for both` on that entry. Update the file's header comment to cite the PDFs and today's date.

- [ ] **Step 2: Write the failing tests.** Replace the old `minLotArea`/`minLotWidth` assertions:

```ts
test("Row Homes 01 matches its PDF", () => {
  const p = patterns.find((x) => x.id === "row-homes-01")!
  assert.deepEqual(p.minimums.lmr, { lotArea: { min: 360, max: 425 }, lotWidth: { min: 13, max: 13 } })
  assert.deepEqual(p.minimums.outside, { lotArea: { min: 600, max: 600 }, lotWidth: { min: 15.2, max: 15.2 }, cornerWidth: 13 })
})
test("every design has both sets with sane ranges", () => { /* min <= max and > 0 for lotArea/lotWidth in both */ })
test("the same lot fits Row Homes 01 inside LMR but not outside", () => {
  const lot = { landSize: 500, frontage: 14 }
  assert.ok(ids(buildablePatterns(lot, "lmr", ["R2 Low Density Residential"])).includes("row-homes-01"))
  assert.ok(!ids(buildablePatterns(lot, "outside", ["R2 Low Density Residential"])).includes("row-homes-01"))
})
test("unknown area uses outside minimums", () => { /* same lot, "unknown" → no row-homes-01 */ })
test("caveats", () => {
  const R2 = ["R2 Low Density Residential"], R3 = ["R3 Medium Density Residential"]
  const mid = byId("small-lot-apartments-01"), row = byId("row-homes-01"), semi = byId("semis-01")
  assert.equal(caveatFor(mid, "outside", R2), "Needs zoning that permits apartments (R3/R4)")
  assert.equal(caveatFor(mid, "outside", R3), null)
  assert.equal(caveatFor(mid, "lmr", R2), "Needs zoning that permits apartments (R3/R4)")
  assert.equal(caveatFor(mid, "tod", R2), null)
  assert.equal(caveatFor(mid, "outside", ["R2 Low Density Residential", "R4 High Density Residential"]), null)
  assert.equal(caveatFor(mid, "outside", null), "Needs zoning that permits apartments (R3/R4)")
  assert.equal(caveatFor(row, "outside", R2), "Only if the council LEP permits multi-dwelling housing")
  assert.equal(caveatFor(row, "outside", null), "Only if the council LEP permits multi-dwelling housing")
  assert.equal(caveatFor(row, "outside", R3), null)
  assert.equal(caveatFor(row, "lmr", R2), null)
  assert.equal(caveatFor(semi, "outside", R2), null)
})
test("dimmed designs sort after undimmed ones", () => { /* 2000 m², 30 m, "outside", R2 → all caveat === null entries precede caveat !== null */ })
```

Rewrite the existing fit/width/`fitsLargest` tests against `minimums.lmr` values with `area = "lmr"`. Zone matching: a zoning string counts as R3/R4 when it starts with `"R3"` or `"R4"`, and as R2 when it starts with `"R2"`. Multi-dwelling kinds are `terraces`, `row-homes` and `manor-homes`.

- [ ] **Step 3: Run `node --test lib/pattern-book.test.ts`.** Expected: FAIL.
- [ ] **Step 4: Implement** the data and functions.
- [ ] **Step 5: Run `pnpm test`.** Expected: all PASS (including `mock-data.test.ts`).
- [ ] **Step 6: Commit** `lib/pattern-book.ts lib/pattern-book.test.ts` with "feat: Pattern Book minimums inside vs outside LMR, with zoning caveats".

### Task 3: Render area-aware patterns and verdict

**Files:**
- Modify: `components/buildable-patterns.tsx`, `components/property-drawer.tsx:216-220`

**Interfaces:**
- Consumes: `buildablePatterns`, `minimumsFor`, `smallestMinimums`, `MinSet` (Task 2); `PlanningArea`, `areaFromFlags` (Task 1).
- Produces: `BuildablePatterns({ lot, area, at })` with `area: PlanningArea | "loading"`, replacing `inLmrOrTod`.

- [ ] **Step 1: Implement.**
  - Fit with `area === "loading" ? "unknown" : area`, and `zoning = checks.status === "ok" ? checks.checks.controls.zoning : null`.
  - `PatternRow` summary and metric rows show the chosen set (`min {lotArea}, {lotWidth} wide`, plus `(cornerWidth m corner/rear-lane)` when set). Add a chip "LMR minimums" or "Outside-LMR minimums" next to the intro line.
  - A dimmed row has `opacity-60` and the caveat in small `text-warning` under the summary.
  - `Verdict`: "{n} designs fit · {m} need council approval · …". Omit the middle part when m = 0. n counts only `caveat === null`. While area is `"loading"`, show the existing loader with "checking LMR/TOD area…".
  - Notes list: remove "Low-rise minimums are for LMR housing areas…" and the old mid-rise warning. Add "Couldn't check LMR/TOD area, showing outside-LMR minimums" when area is `unknown`. Keep "The LEP minimum lot size is shown above, not applied."
  - `property-drawer.tsx`: pass `area={areaFromFlags(p)}`.
- [ ] **Step 2: Run `pnpm exec tsc --noEmit` and `pnpm test`.** Expected: no new errors (compare with `git stash`-free baseline: run tsc on `main` first if unsure), tests PASS.
- [ ] **Step 3: Commit** the two files with "feat: show LMR or outside-LMR Pattern Book minimums and zoning caveats".

### Task 4: Live drawer area status

**Files:**
- Modify: `components/live-drawer.tsx:208-228`

**Interfaces:**
- Consumes: `planningAreaFor`, `PlanningArea` (Task 1); `BuildablePatterns` with `area` (Task 3).

- [ ] **Step 1: Implement** `usePlanningArea(lat, lng): PlanningArea | "loading"` in `live-drawer.tsx`, with the same cancel-flag pattern as `useSiteChecks`. Run it only when `siteChecksCover(l.state)`.
  - Info box: replace the LMR/TOD sentence with the status line ("In LMR housing area" / "In TOD area" / "Outside LMR and TOD" / "Couldn't check LMR/TOD area", or "Checking LMR/TOD area…" while loading). The score sentence becomes "Not scored yet. N3X7 score isn't available for live listings." when `features.score`.
  - Pass `area` to `BuildablePatterns`.
- [ ] **Step 2: Run `pnpm exec tsc --noEmit`, `pnpm test`.** Expected: as Task 3.
- [ ] **Step 3: Browser check** (Chrome, `pnpm dev`, Live source):
  - 6 David St Marrickville shows "Outside LMR and TOD" and outside-LMR minimums. Mid-rise and terraces/row/manor rows are dimmed with caveats. The verdict counts only the semis that fit.
  - A live listing inside the brown (LMR) layer shows "In LMR housing area" with LMR minimums. A listing in pink shows "In TOD area".
  - Switch quickly between two listings: the status never shows the previous listing's area.
  - A demo listing (Demo source) still renders, using its flags.
  If browser automation fails, say so and list these as not visually verified.
- [ ] **Step 4: Commit** `components/live-drawer.tsx` with "feat: show LMR/TOD area for live listings".

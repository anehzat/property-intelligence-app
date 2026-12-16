# Live Listing Frontage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show an estimated street frontage on NSW Live (Cotality) listings (card, drawer, Pattern Book check) and let staff filter the loaded page by it.

**Architecture:** A pure module `lib/frontage.ts` queries NSW Spatial Services Lot and Road polygons around a listing, finds the lot edges that face a road, and caches the result per location. The store looks up frontage for every eligible listing on the loaded page and exposes the results plus a filtered list. The card, drawer, panel and map read from the store.

**Tech Stack:** Next.js 16 / React 19 client components, TypeScript, Node built-in test runner (`node --test`, native TS), NSW ArcGIS FeatureServer REST.

**Spec:** `docs/superpowers/specs/2026-12-16-live-frontage-design.md`

## Global Constraints

- Data source: `https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/FeatureServer`, layer **8** = Lot, layer **6** = Road. Query with `inSR=4326`, `outSR=4326`, `returnGeometry=true`, `outFields=cadid` (`objectid` returns a 400 on layer 6), `f=json`.
- Only listings with `state === "NSW"` and `type` `"house"` or `"development"` get a lookup. Everything else shows "—" and makes no request.
- Street-edge rule: lot edges ≥ 0.5 m; test a point 1.5 m outside the edge midpoint; inside a Road polygon → street edge. Join consecutive street edges that turn < 25° into one run. `frontage` = longest run rounded to 1 decimal. `null` when no lot contains the point or no street edge is found.
- At most 4 lookups in flight. Cache per location for the session; drop failures so they can retry.
- Frontage filter options reuse `frontageOptions` from `lib/search.ts` (`[0, 10, 15, 20, 25]`). The filter is client-side over the loaded page only.
- Copy, exactly:
  - Panel note: `Frontage is estimated from NSW cadastre (NSW only). TOD flags aren't available yet.`
  - Drawer note: `Estimated from NSW cadastre lot and road boundaries.`
  - Drawer extra line: `Also {n} m to another road`
  - Panel hidden line: `{N} hidden: frontage unknown`
  - Card: `{n} m front`
- Test files import with `.ts` extensions and `import type` for local types (Node native TS).
- No API (`api/`) changes. `lib/types.ts` `LiveListing` is unchanged.
- Work on branch `feat/live-frontage`. Stage only the files each task lists: the working tree has unrelated uncommitted changes (`CLAUDE.md`, `components/layer-controls.tsx`, `components/property-map.tsx`, `lib/arcgis*.ts`, `lib/layer-colors.ts`) that must not be committed. `components/property-map.tsx` is in both sets, so stage it with `git add -p`.

## Review Focus

1. **Rear lanes and corner lots**: a lot with two road edges must report the longest as `frontage` and the rest in `otherStreetEdges`, never the sum. *Test: Task 1 `corner lot reports the longest run and lists the other`.*
2. **The closing edge of a ring must not be counted twice** (the prototype did this, giving `[12.1, 12.1]`). *Test: Task 1 `a run that wraps past the ring start is counted once`.*
3. **Ring orientation**: Esri outer rings are clockwise, but the test must also pass for counter-clockwise rings, or the outward point lands inside the lot. *Test: Task 1 `same result for clockwise and counter-clockwise rings`.*
4. **Stale page**: after paging, the filter must use only the current page's listings, and a lookup that finishes late must not add a listing from an old page. *Test: Task 3 `filterByFrontage ignores lookups for listings not in the list`.*
5. **Service down**: a timeout or HTTP error must show "—" and stay retryable, not cache `null` as "no frontage". *Test: Task 2 `frontageFor drops a failed lookup so the next call retries`.*

---

### Task 1: Frontage geometry (pure)

**Files:**
- Create: `lib/frontage.ts`
- Test: `lib/frontage.test.ts`

**Interfaces:**
- Produces:
  - `type Rings = number[][][]` (Esri rings, `[lng, lat]`)
  - `interface Frontage { frontage: number | null; otherStreetEdges: number[] }`
  - `computeFrontage(lat: number, lng: number, lots: Rings[], roads: Rings[]): Frontage`. `lots` = one entry per lot feature; `otherStreetEdges` = the other runs ≥ 3 m, longest first, 1 decimal.

Build fixtures in metres around a fixed origin and convert to degrees with the same projection the module uses: `x = (lng − lng0) · 111320 · cos(lat0)`, `y = (lat − lat0) · 110574`. Put a `toDeg(points)` helper in the test file.

- [ ] **Step 1: Write the failing tests** in `lib/frontage.test.ts`:
  - `mid-block lot facing one road reports that edge`: lot 15 × 40 m (x 0..15, y 0..40), point (7.5, 20), road polygon y −20..0 across x −50..65. A neighbour lot at x 15..30. Expect `{ frontage: 15, otherStreetEdges: [] }`.
  - `corner lot reports the longest run and lists the other`: lot 15 × 30 m, roads along y < 0 and x < 0. Expect `{ frontage: 30, otherStreetEdges: [15] }`.
  - `a run that wraps past the ring start is counted once`: the same lot as the first test, but the ring starts at the midpoint of the road edge (so the road edge is split across the start and end). Expect `frontage: 15` and `otherStreetEdges: []`.
  - `same result for clockwise and counter-clockwise rings`: the first test with the lot ring reversed gives a deep-equal result.
  - `a curved road edge joins into one run`: road boundary made of 4 segments turning 10° each, total 20 m. Expect `frontage` ≈ 20 (±0.2).
  - `no road next to the lot gives null`: road polygon 100 m away. Expect `{ frontage: null, otherStreetEdges: [] }`.
  - `point outside every lot gives null`: point at (−5, −5). Expect `frontage: null`.
  - `battle-axe handle reports the handle width`: lot shaped with a 3.5 m handle touching the road. Expect `frontage: 3.5`.

- [ ] **Step 2: Run the tests and check they fail**

Run: `node --test lib/frontage.test.ts`
Expected: FAIL, cannot find module `./frontage.ts`.

- [ ] **Step 3: Implement `computeFrontage`** in `lib/frontage.ts`

Use the Global Constraints rule. Project to local metres around (lat, lng). Ray-cast point-in-polygon on outer rings (`rings[0]`). Pick the outward normal from the sign of the shoelace area. To join runs across the ring start: rotate the edge list so it begins just after a non-street edge (if every edge is a street edge, treat the whole ring as one run).

- [ ] **Step 4: Run the tests and check they pass**

Run: `node --test lib/frontage.test.ts`
Expected: all 8 PASS.

- [ ] **Step 5: Commit**

```bash
git switch -c feat/live-frontage
git add lib/frontage.ts lib/frontage.test.ts
git commit -m "feat: compute lot frontage from cadastre lot and road polygons"
```

### Task 2: Fetching, eligibility and cache

**Files:**
- Modify: `lib/frontage.ts`
- Test: `lib/frontage.test.ts`

**Interfaces:**
- Consumes: `computeFrontage`, `Rings`, `Frontage` (Task 1)
- Produces:
  - `NSW_PARCELS = "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/FeatureServer"`
  - `parcelQueryUrl(layer: 6 | 8, lat: number, lng: number): string`. Envelope `lng±0.0005, lat±0.0005` (`esriGeometryEnvelope`), params as in Global Constraints.
  - `frontageApplies(l: Pick<LiveListing, "state" | "type">): boolean`
  - `fetchFrontage(lat: number, lng: number, fetchFn?: typeof fetch): Promise<Frontage>`. Fetches both layers in parallel and **throws** on a network error, non-OK status, or `error` in the JSON body.
  - `frontageFor(lat: number, lng: number): Promise<Frontage>`. Session cache keyed `lat.toFixed(6),lng.toFixed(6)`, deletes the entry on rejection, and runs at most 4 `fetchFrontage` calls at once (simple queue in the module).

- [ ] **Step 1: Write the failing tests**
  - `parcelQueryUrl asks for lot or road polygons in a small WGS84 envelope`: for layer 8 at (−33.78, 150.9), the path is `${NSW_PARCELS}/8/query`, `geometry` = `150.8995,-33.7805,150.9005,-33.7795`, and `outFields` = `cadid`, `inSR`/`outSR` = `4326`, `returnGeometry` = `true`.
  - `frontageApplies only for NSW houses and development sites`: true for `{state:"NSW",type:"house"}` and `{state:"NSW",type:"development"}`. False for an NSW `apartment` and a `{state:"SA",type:"house"}`.
  - `fetchFrontage combines lot and road layers`: the fake fetch returns the Task 1 mid-block fixtures by URL path (`/8/` lots, `/6/` roads). Expect `frontage: 15`.
  - `fetchFrontage throws when a layer answers with an ArcGIS error`: the fake returns `{ error: { code: 400 } }` for `/6/`, so it `assert.rejects`.
  - `frontageFor drops a failed lookup so the next call retries`: inject the fetch through an exported test hook `__setFrontageFetch(fn)`. The first call rejects, the second resolves, and the fake saw 2 rounds of requests.

- [ ] **Step 2: Run and check they fail**

Run: `node --test lib/frontage.test.ts`
Expected: the new tests FAIL (missing exports); the Task 1 tests still PASS.

- [ ] **Step 3: Implement the exports above** in `lib/frontage.ts`, plus `__setFrontageFetch(fn: typeof fetch): void`, which also clears the cache.

- [ ] **Step 4: Run and check they pass**

Run: `node --test lib/frontage.test.ts`
Expected: all PASS.

- [ ] **Step 5: Live check against NSW** (one-off, not a committed test)

Run: `node -e 'import("./lib/frontage.ts").then(m=>m.fetchFrontage(-33.784539,150.908801)).then(r=>console.log(JSON.stringify(r)))'`
Expected: `frontage` ≈ 21.4 (1 Dorset Street, Blacktown, from the prototype).

- [ ] **Step 6: Commit**

```bash
git add lib/frontage.ts lib/frontage.test.ts
git commit -m "feat: fetch and cache live listing frontage from NSW parcels"
```

### Task 3: Page filter (pure)

**Files:**
- Modify: `lib/frontage.ts`
- Test: `lib/frontage.test.ts`

**Interfaces:**
- Produces:
  - `type FrontageLookup = { status: "loading" } | { status: "ok"; value: Frontage } | { status: "error" }`
  - `filterByFrontage<T extends { id: string }>(listings: T[], lookups: Record<string, FrontageLookup>, min: number): { visible: T[]; hiddenUnknown: number }`

- [ ] **Step 1: Write the failing tests**
  - `filterByFrontage with min 0 keeps every listing`: with any lookups, `visible` = all and `hiddenUnknown` = 0.
  - `filterByFrontage keeps known frontages at or above min`: lookups a = 20, b = 19.9, c = 25 and min 20 give `visible` ids `["a","c"]` in input order, `hiddenUnknown` = 0.
  - `filterByFrontage counts loading, error, null and missing as unknown`: four listings with `loading`, `error`, `ok` + `frontage: null`, and no entry give `visible` = [] and `hiddenUnknown` = 4.
  - `filterByFrontage ignores lookups for listings not in the list`: lookups for an id absent from `listings` change nothing.

- [ ] **Step 2: Run and check they fail**

Run: `node --test lib/frontage.test.ts`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement `filterByFrontage`.**

- [ ] **Step 4: Run and check they pass**

Run: `pnpm test`
Expected: all test files PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/frontage.ts lib/frontage.test.ts
git commit -m "feat: filter a page of live listings by minimum frontage"
```

### Task 4: Store wiring and map markers

**Files:**
- Modify: `lib/store.tsx` (the `N3X7State` interface around lines 69–110, the live effect around 253–283, and the context value around 440–500)
- Modify: `components/property-map.tsx:373-383` (live markers)

**Interfaces:**
- Consumes: `frontageApplies`, `frontageFor`, `filterByFrontage`, `FrontageLookup` (Tasks 2–3)
- Produces on `useN3X7()`:
  - `liveFrontage: Record<string, FrontageLookup>`, keyed by `LiveListing.id`
  - `liveMinFrontage: number` and `setLiveMinFrontage: (n: number) => void`
  - `visibleLive: LiveListing[]` and `liveHiddenUnknown: number`, from `filterByFrontage(live.listings, liveFrontage, liveMinFrontage)` in a `useMemo`

- [ ] **Step 1: Add the state and effect.** When `live.listings` changes, start a lookup for each listing where `frontageApplies` is true and that isn't already in `liveFrontage`: set `loading`, then `ok` or `error`. Use a `cancelled` flag in the effect cleanup, as the listings effect does. `liveMinFrontage` survives page changes and resets to 0 when `liveQuery.suburb` changes.

- [ ] **Step 2: Map markers.** In `property-map.tsx`, render live markers from `visibleLive` instead of `live.listings`. Keep the Cotality logo condition on `live.listings.length`.

- [ ] **Step 3: Type-check and run the tests**

Run: `pnpm exec tsc --noEmit && pnpm test`
Expected: no new type errors in `lib/store.tsx` or `components/property-map.tsx`, and all tests PASS.

- [ ] **Step 4: Commit.** Stage only this task's hunks in `property-map.tsx`.

```bash
git add lib/store.tsx
git add -p components/property-map.tsx
git commit -m "feat: look up frontage for loaded live listings and filter markers"
```

### Task 5: Card, drawer and panel UI

**Files:**
- Modify: `components/live-listing-card.tsx` (stats row)
- Modify: `components/live-drawer.tsx:109-124`
- Modify: `components/live-panel.tsx:53-72` (filters and note) and `:92-101` (list)

**Interfaces:**
- Consumes: `liveFrontage`, `liveMinFrontage`, `setLiveMinFrontage`, `visibleLive`, `liveHiddenUnknown` (Task 4), and `frontageOptions` from `@/lib/search`.

- [ ] **Step 1: Card.** After the land item, show a `Ruler` icon (lucide) and `{n} m front` when the lookup is `ok` with a number. While it is `loading`, show a muted `… m front`. Show nothing otherwise.

- [ ] **Step 2: Drawer.**
  - Make the tile grid 5 columns on `sm` and up (`grid-cols-3 sm:grid-cols-5`), and add a `Frontage` tile: `≈ {n} m`, `…` while loading, otherwise `—`.
  - Replace the info note:
    - with `features.score`: `Not scored yet. N3X7 score and LMR/TOD flags aren't available for live listings.`
    - otherwise: `LMR/TOD flags aren't available for live listings yet.`
  - When frontage is known, add `Estimated from NSW cadastre lot and road boundaries.` and, for each entry in `otherStreetEdges`, `Also {n} m to another road`.
  - Pass `frontage: <number or null>` to `BuildablePatterns`.

- [ ] **Step 3: Panel.**
  - Add a `Frontage` select next to `Land`, in the same markup, bound to `liveMinFrontage`, with options from `frontageOptions` (`Any` for 0, else `{n} m+`) and `aria-label="Minimum frontage"`.
  - Replace the note with the Global Constraints panel copy.
  - Render cards from `visibleLive`. When `liveHiddenUnknown > 0`, show `{N} hidden: frontage unknown` above the grid.
  - When `visibleLive` is empty but `live.listings` is not, show the existing "No listings match these filters." box.

- [ ] **Step 4: Type-check and test**

Run: `pnpm exec tsc --noEmit && pnpm test`
Expected: no new type errors, and all tests PASS.

- [ ] **Step 5: Check in the browser.** Run `pnpm dev`, sign in, and open Discover in Live mode, suburb Blacktown.
  - [ ] Cards show `… m front`, then numbers. 1 Dorset Street shows ≈ 21.4 m.
  - [ ] Frontage `20 m+` narrows both the list and the map markers, and the hidden line appears when lookups are unknown.
  - [ ] Next page: the filter stays on and the new page's listings get their own lookups.
  - [ ] The drawer shows the Frontage tile, the source note, and the Pattern Book check without "Frontage unknown".
  - [ ] Unit listings and a non-NSW suburb (e.g. Norwood) show "—" and make no requests to `portal.spatial.nsw.gov.au` (Network panel).
  - [ ] At phone width the drawer tiles wrap without horizontal scroll.

  If browser automation fails, say so and list these items as not visually verified.

- [ ] **Step 6: Commit**

```bash
git add components/live-listing-card.tsx components/live-drawer.tsx components/live-panel.tsx
git commit -m "feat: show and filter by estimated frontage on live listings"
```

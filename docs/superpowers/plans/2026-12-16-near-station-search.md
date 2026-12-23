# Near-station Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Blacktown near station" (or "Marrickville gần metro") loads that suburb's live Cotality listings and filters the loaded page by straight-line distance to the nearest NSW train or metro station. Cards and the drawer show that distance.

**Architecture:** A one-off script snapshots the operational NSW stations into a generated TS module. Pure helpers in `lib/stations.ts` find the nearest station and filter a page. `lib/search-route.ts` gains `parseLiveSearch`, which pulls out the station intent and the suburb. The store holds `liveNearStationM`, and it is applied after the frontage filter in `visibleLive`. No API change.

**Tech Stack:** Next.js 16 / React 19 / TypeScript, Node 24 `node --test`, NSW Spatial Services ArcGIS FeatureServer (script only).

**Spec:** `docs/superpowers/specs/2026-12-16-near-station-search-design.md`

## Global Constraints

- Station source: `https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Transport_Theme/FeatureServer/0/query`, `where=generalname LIKE '%STATION%' AND operationalstatus = 1`, `outSR=4326`. Send a normal Chrome user agent.
- Names: title case, with "Railway Station" shortened to "Station" ("BLACKTOWN RAILWAY STATION" → "Blacktown Station").
- Radius defaults: `tod` / `transport oriented` → 400 m. Any other station intent → 800 m. An explicit radius in the sentence wins.
- Select options: Any (0) / 400 / 800 / 1200 m. A parsed value outside the list is added to the options, sorted.
- Card distance shows only when it is under 3000 m. Format: under 1000 m → `"650 m"` (rounded to 10 m); otherwise `"1.4 km"` (1 decimal).
- Drawer note, exact text: `Straight-line distance to the nearest train or metro station (NSW Spatial Services).`
- Panel copy, exact text: `Any Australian suburb Cotality knows. Frontage is estimated from NSW cadastre (NSW only). Station distance is straight-line, NSW train and metro stations. TOD flags aren't available yet.`
- Need-suburb notice, exact text: `Add a suburb, e.g. "Blacktown near station".`
- Station data is a generated **TS module** (`lib/stations-data.ts`, `export const STATIONS: [string, number, number][]`), not `.json`. This deviates from the spec's `lib/stations.json` so that Node tests and Next both import it with no JSON import attributes. Same content.
- Test-imported modules: `import type` for local types, and runtime imports use the `.ts` extension.
- Type-check with `pnpm exec tsc --noEmit` (the build ignores type errors).
- Commit only the files each task names. `CLAUDE.md`, `.env.local.bak`, `next-env.d.ts` and `tsconfig.tsbuildinfo` are the user's and must stay unstaged. Work on branch `feat/near-station-search`.

## Review Focus

1. **Suburb names that contain intent words.** "Station" must only match as a whole word, and "Railton", "Garfield" and "Toddington" must survive intact. Pinned in Task 2.
2. **Vietnamese typed on macOS.** The IME may deliver decomposed (NFD) "gần". Normalize to NFC before matching. Pinned in Task 2.
3. **Radius phrasings.** "within 400m", "500 metres", "1km", "1.5 km" must all parse, and a bare number with no unit must not ("Blacktown 2148 near station" keeps 800). Pinned in Task 2.
4. **Bad coordinates.** A listing with `lat`/`lng` of 0 or NaN, or a non-NSW `state`, has no station. It is hidden and counted when the filter is on, never shown as "0 m to …". Pinned in Task 1.
5. **Back-to-back searches.** "Blacktown near station" then "Glebe near metro" must keep a radius, and a plain "Glebe" afterwards must reset it to Any. The store must **not** reset the station filter in the `liveQuery.suburb` effect the way frontage does, or the radius set by the search gets wiped. Pinned in Task 3's manual check.

---

### Task 1: Station data and nearest-station helpers

**Files:**
- Create: `scripts/fetch-stations.mjs`, `lib/stations-data.ts` (generated, committed), `lib/stations.ts`
- Test: `lib/stations.test.ts`

**Interfaces:**
- Produces:
  - `STATIONS: [string, number, number][]` (name, lat, lng) from `lib/stations-data.ts`
  - `nearestStation(lat: number, lng: number, list?: [string, number, number][]): { name: string; distanceM: number } | null`. Returns null for non-finite or zero coordinates. `list` defaults to `STATIONS`.
  - `stationFor(l: Pick<LiveListing, "lat" | "lng" | "state">): { name: string; distanceM: number } | null`. Returns null when `state` is non-empty and not `"NSW"`.
  - `formatDistance(m: number): string`
  - `STATION_CARD_MAX_M = 3000`, `nearStationOptions = [0, 400, 800, 1200]`
  - `filterByStation<T extends Pick<LiveListing, "lat" | "lng" | "state">>(listings: T[], maxM: number): { visible: T[]; hiddenNoStation: number }`

- [ ] **Step 1: Write and run the snapshot script.** `scripts/fetch-stations.mjs` (plain Node ESM, no deps) queries the source in Global Constraints with `outFields=generalname`, `returnGeometry=true`, `f=json` and `resultRecordCount=2000`. It fails loudly if `exceededTransferLimit` is set or fewer than 300 features come back. It writes `lib/stations-data.ts` with a header comment naming the source, the date and `node scripts/fetch-stations.mjs`. Rows are sorted by name and coordinates rounded to 6 decimals. Run `node scripts/fetch-stations.mjs`. Expected: about 392 rows, including "Tallawong Station", "Blacktown Station" and "Victoria Cross Station".

- [ ] **Step 2: Write the failing tests** in `lib/stations.test.ts`:

```ts
const tiny: [string, number, number][] = [["Blacktown Station", -33.7687, 150.9063], ["Seven Hills Station", -33.7741, 150.9365]]
test("nearestStation picks the closest and measures metres", () => {
  const r = nearestStation(-33.7700, 150.9080, tiny)!
  assert.equal(r.name, "Blacktown Station")
  assert.ok(r.distanceM > 150 && r.distanceM < 300)
})
test("nearestStation rejects bad coordinates", () => {
  assert.equal(nearestStation(0, 0, tiny), null)
  assert.equal(nearestStation(NaN, 150.9, tiny), null)
})
test("stationFor skips listings outside NSW but allows an unknown state", () => {
  assert.equal(stationFor({ lat: -37.81, lng: 144.96, state: "VIC" }), null)
  assert.ok(stationFor({ lat: -33.7700, lng: 150.9080, state: "" }))
})
test("STATIONS snapshot covers metro and train", () => {
  const names = STATIONS.map((s) => s[0])
  for (const n of ["Tallawong Station", "Victoria Cross Station", "Blacktown Station", "Marrickville Station"]) assert.ok(names.includes(n), n)
  assert.ok(STATIONS.length > 300)
})
test("formatDistance", () => {
  assert.equal(formatDistance(647), "650 m")
  assert.equal(formatDistance(1000), "1.0 km")
  assert.equal(formatDistance(1449), "1.4 km")
})
test("filterByStation keeps listings within the radius and counts the ones with no station", () => {
  const near = { id: "a", lat: -33.7700, lng: 150.9080, state: "NSW" }
  const far = { id: "b", lat: -33.70, lng: 150.80, state: "NSW" }
  const vic = { id: "c", lat: -37.81, lng: 144.96, state: "VIC" }
  const bad = { id: "d", lat: 0, lng: 0, state: "NSW" }
  assert.deepEqual(filterByStation([near, far, vic, bad], 0), { visible: [near, far, vic, bad], hiddenNoStation: 0 })
  assert.deepEqual(filterByStation([near, far, vic, bad], 800), { visible: [near], hiddenNoStation: 2 })
})
```

- [ ] **Step 3:** Run `node --test lib/stations.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 4: Implement `lib/stations.ts`.** Do a linear scan using `distanceMeters` from `./search.ts`. `filterByStation` with `maxM <= 0` returns the input unchanged.
- [ ] **Step 5:** Run `node --test lib/stations.test.ts`. Expected: PASS. Run `pnpm test`. Expected: all pass.
- [ ] **Step 6: Commit.**

```bash
git add scripts/fetch-stations.mjs lib/stations-data.ts lib/stations.ts lib/stations.test.ts
git commit -m "feat: NSW station snapshot and nearest-station helpers"
```

### Task 2: Understand station intent in searches

**Files:**
- Modify: `lib/search-route.ts`
- Test: `lib/search-route.test.ts`

**Interfaces:**
- Consumes: `liveSuburbQuery` from `./live.ts` (unchanged).
- Produces:
  - `parseLiveSearch(text: string): { suburb: string | null; nearStationM: number }`. `nearStationM` is 0 when there is no station intent. `suburb` is the raw leftover text (trimmed, single-spaced) or null when nothing is left.
  - `SearchRoute` live variant becomes `{ kind: "live"; suburb: string; nearStationM: number }`, and a new variant `{ kind: "need-suburb" }` is added.
  - `NEED_SUBURB_MESSAGE` (exact text in Global Constraints).

- [ ] **Step 1: Write the failing tests.** Update the existing `routeSearch` live expectations to include `nearStationM: 0`, then add:

```ts
test("parseLiveSearch reads station intent and leaves the suburb", () => {
  assert.deepEqual(parseLiveSearch("Blacktown near station"), { suburb: "Blacktown", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("blacktown gần ga"), { suburb: "blacktown", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("Marrickville gần metro"), { suburb: "Marrickville", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("houses near metro in Rouse Hill"), { suburb: "Rouse Hill", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("nhà bán quanh ga Seven Hills"), { suburb: "Seven Hills", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("Glebe TOD"), { suburb: "Glebe", nearStationM: 400 })
  assert.deepEqual(parseLiveSearch("Quakers Hill"), { suburb: "Quakers Hill", nearStationM: 0 })
  assert.deepEqual(parseLiveSearch("near metro"), { suburb: null, nearStationM: 800 })
})
test("parseLiveSearch radius phrasings", () => {
  assert.equal(parseLiveSearch("Seven Hills within 400m of station").nearStationM, 400)
  assert.equal(parseLiveSearch("Blacktown 500 metres from station").nearStationM, 500)
  assert.equal(parseLiveSearch("Blacktown within 1km of train").nearStationM, 1000)
  assert.equal(parseLiveSearch("Blacktown 1.5 km near station").nearStationM, 1500)
  assert.equal(parseLiveSearch("Blacktown 2148 near station").nearStationM, 800)
  assert.equal(parseLiveSearch("Blacktown 2148 near station").suburb, "Blacktown 2148")
})
test("parseLiveSearch leaves suburbs that only contain intent letters", () => {
  for (const s of ["Railton", "Garfield", "Toddington", "Station Creek"]) {
    assert.deepEqual(parseLiveSearch(s), { suburb: s, nearStationM: 0 })
  }
})
test("parseLiveSearch normalizes decomposed Vietnamese", () => {
  assert.deepEqual(parseLiveSearch("Blacktown gà̂n ga".normalize("NFD")), { suburb: "Blacktown", nearStationM: 800 })
})
test("routeSearch carries the radius and asks for a suburb when there is none", () => {
  assert.deepEqual(routeSearch("Blacktown near station", demo, live), { kind: "live", suburb: "Blacktown", nearStationM: 800 })
  assert.deepEqual(routeSearch("near metro", demo, live), { kind: "need-suburb" })
})
```

"Station Creek" is a real NSW locality. A suburb word is only consumed as intent when it follows a proximity word (`near`, `close to`, `around`, `walk to`, `gần`, `quanh`) or is `tod` / `transport oriented`.

- [ ] **Step 2:** Run `node --test lib/search-route.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `parseLiveSearch`.** Order of operations: NFC-normalize. Pull out and remove the radius (`(\d+(?:\.\d+)?)\s*(km|m|metres|meters)\b`, km × 1000). Remove the station phrase (`(near|close to|around|walk to|gần|quanh|of|from|từ)\s+(the\s+)?(station|train|metro|rail|ga)\b`) or `\btod\b|transport[- ]oriented`. The radius only counts, and is only removed, when a station phrase is present. Then remove whole-word filler: `properties, property, houses, house, homes, for sale, in, of, from, with, within, nhà, bán, đất`. Use Unicode-aware word boundaries (`(?<![\p{L}\d])…(?![\p{L}\d])` with the `u` flag), because `\b` breaks on "gần". `routeSearch` uses it only on the live path; the demo and AI branches are unchanged.
- [ ] **Step 4:** Run `node --test lib/search-route.test.ts`. Expected: PASS. Run `pnpm test`. Expected: all pass.
- [ ] **Step 5: Commit.**

```bash
git add lib/search-route.ts lib/search-route.test.ts
git commit -m "feat: read near-station intent from live searches"
```

### Task 3: Station filter in the store, panel and search bar

**Files:**
- Modify: `lib/store.tsx` (state next to `liveMinFrontage`; `liveFiltered` memo around line 457; the context value)
- Modify: `components/live-panel.tsx` (select after Frontage, copy at line 86, hidden line at line 113)
- Modify: `components/search-bar.tsx` (`submit`)

**Interfaces:**
- Consumes: `filterByStation`, `nearStationOptions` (Task 1); `SearchRoute`, `NEED_SUBURB_MESSAGE` (Task 2).
- Produces on `useN3X7()`: `liveNearStationM: number`, `setLiveNearStationM: (m: number) => void`, `liveHiddenNoStation: number`. `visibleLive` is now frontage-filtered and then station-filtered.

- [ ] **Step 1: Store.** Add the state and the setter, and compute `filterByStation(frontageResult.visible, liveNearStationM)`. Do **not** add it to the `liveQuery.suburb` reset effect (Review Focus 5).
- [ ] **Step 2: Search bar.** On `route.kind === "live"`, call `setLiveNearStationM(route.nearStationM)` alongside `setLiveQuery`. On `"need-suburb"`, call `setNotice(NEED_SUBURB_MESSAGE)`.
- [ ] **Step 3: Panel.** Add a "Near station" select styled like Frontage (`aria-label="Maximum distance to a station"`). Options come from `nearStationOptions` plus the current value if it is missing, sorted. Labels: `Any`, `400 m`, `1.5 km` via `formatDistance`. Show `{liveHiddenNoStation} hidden: no NSW station distance` as its own line next to the frontage line. Replace the copy with the exact text from Global Constraints.
- [ ] **Step 4:** Run `pnpm exec tsc --noEmit` and `pnpm test`. Expected: no errors, all pass.
- [ ] **Step 5: Manual check** on `pnpm dev` with Live: search "Blacktown near station" → select shows 800 m and the list narrows. Then "Glebe near metro" → still 800 m. Then "Glebe" → Any. Then "near metro" → the notice. Paging keeps the radius.
- [ ] **Step 6: Commit.**

```bash
git add lib/store.tsx components/live-panel.tsx components/search-bar.tsx
git commit -m "feat: near-station filter for live listings, set from the search bar"
```

### Task 4: Show the distance on cards and in the drawer

**Files:**
- Modify: `components/live-listing-card.tsx` (stats row near line 31)
- Modify: `components/live-drawer.tsx` (tiles near line 110, note near line 125)

**Interfaces:**
- Consumes: `stationFor`, `formatDistance`, `STATION_CARD_MAX_M` (Task 1).

- [ ] **Step 1: Card.** When `stationFor(l)` returns a distance under `STATION_CARD_MAX_M`, add a stat with the lucide `TrainFront` icon: `{formatDistance(d)} to {name}`. Memoize per listing with `useMemo`.
- [ ] **Step 2: Drawer.** Add a "Nearest station" block under the tile grid, not a sixth tile, since a station name doesn't fit a tile. Show the name and the formatted distance, or "—" when there's no station. Add the exact note text when a station is shown. Change the grid's `sm:grid-cols-5` only if the layout needs it.
- [ ] **Step 3:** Run `pnpm exec tsc --noEmit`. Expected: no errors.
- [ ] **Step 4: Browser check** at desktop and 390 px widths: the Blacktown cards show "… to Blacktown Station" or "Seven Hills Station", and the drawer shows the block and note. A Glebe listing shows a station under 3 km (Redfern or Central area). Take screenshots. If browser automation fails, say so and list what was not checked.
- [ ] **Step 5: Commit.**

```bash
git add components/live-listing-card.tsx components/live-drawer.tsx
git commit -m "feat: show distance to the nearest station on live cards and drawer"
```

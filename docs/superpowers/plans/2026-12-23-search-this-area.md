# Search This Area Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Google-Maps-style "Search this area" pill that appears after the user pans or zooms and reloads listings for the area in view.

**Architecture:** Live mode: a pure `lib/suburb-at.ts` looks up the NSW suburb under the map centre (NSW Administrative Boundaries FeatureServer layer 2) and the store runs the normal suburb search without flying the map. Demo mode: a `bounds` filter in `lib/search.ts` limits demo listings to the visible box. A react-leaflet child component renders the pill and tells user moves from app `flyTo` moves.

**Tech Stack:** Next.js 16 / React 19, react-leaflet + Leaflet, Tailwind v4, Node built-in test runner (`node --test`, native TS).

**Spec:** `docs/superpowers/specs/2026-12-23-search-this-area-design.md`

## Global Constraints

- No API/Lambda change. Everything runs in the browser (static export).
- Lookup service: `https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Administrative_Boundaries_Theme/FeatureServer/2/query`, field `suburbname`.
- Copy, exactly: `Search this area`, `Searching…`, `No suburb here`.
- Searches from the search bar still fly to results as today. Only area searches skip the fly.
- `lib/` modules imported by tests: `import type` for local types, `.ts` extension on runtime imports.
- Work on branch `feat/search-this-area`. Commit only files this plan touches (the user's `CLAUDE.md` edit and untracked files stay out).

## Review Focus

1. **Leaflet `invalidateSize` (ResizeObserver in `MapController`) fires `moveend`.** The pill must not appear on resize or on first load. Hence it listens to `dragend`/`zoomend`, never `moveend` (Task 4 browser check).
2. **The search bar runs while an area search is still loading.** The search bar's results must still fly. `setLiveQuery` clears the no-fly flag (Task 3).
3. **Clicking on the same suburb that's already loaded** still reloads and hides the pill, with no stuck spinner (Task 3/4).
4. **A slow or hanging NSW service:** time out after 8 s and show `No suburb here`, with no endless `Searching…` (Task 1 test).
5. **Multi-word or apostrophe names** (`DULWICH HILL`, `O'CONNELL`) are title-cased and accepted by `liveSuburbQuery` (Task 1 test).

---

### Task 0: Branch

- [ ] `git switch -c feat/search-this-area`, then `git add docs/superpowers/specs/2026-12-23-search-this-area-design.md docs/superpowers/plans/2026-12-23-search-this-area.md && git commit -m "docs: search this area design and plan"`

### Task 1: Suburb lookup (`lib/suburb-at.ts`)

**Files:**
- Create: `lib/suburb-at.ts`
- Test: `lib/suburb-at.test.ts`

**Interfaces:**
- Produces:
  - `suburbAtUrl(lat: number, lng: number): string`: point query, `geometry=<lng>,<lat>`, `geometryType=esriGeometryPoint`, `inSR=4326`, `spatialRel=esriSpatialRelIntersects`, `outFields=suburbname`, `returnGeometry=false`, `f=json`.
  - `titleCaseSuburb(name: string): string`: capitalises the first letter after the start, a space, a hyphen or an apostrophe, and lowercases the rest.
  - `parseSuburbAt(body: unknown): string | null`: title-cased `features[0].attributes.suburbname`, or null when it's missing or empty, or when the body is an ArcGIS `{ error }`.
  - `suburbAt(lat: number, lng: number, fetchFn: typeof fetch = fetch, timeoutMs = 8000): Promise<string | null>`: null on network error, non-OK HTTP, timeout (AbortController) or no feature. It never throws.

- [ ] **Step 1: Write failing tests** in `lib/suburb-at.test.ts`:

```ts
test("suburbAtUrl queries the point as lng,lat in WGS84", () => {
  const u = new URL(suburbAtUrl(-33.879, 151.185))
  assert.match(u.pathname, /NSW_Administrative_Boundaries_Theme\/FeatureServer\/2\/query$/)
  assert.equal(u.searchParams.get("geometry"), "151.185,-33.879")
  assert.equal(u.searchParams.get("inSR"), "4326")
  assert.equal(u.searchParams.get("outFields"), "suburbname")
  assert.equal(u.searchParams.get("returnGeometry"), "false")
})
test("titleCaseSuburb", () => {
  assert.equal(titleCaseSuburb("GLEBE"), "Glebe")
  assert.equal(titleCaseSuburb("DULWICH HILL"), "Dulwich Hill")
  assert.equal(titleCaseSuburb("O'CONNELL"), "O'Connell")
  assert.equal(liveSuburbQuery(titleCaseSuburb("O'CONNELL")), "O'Connell") // from ./live.ts
})
test("parseSuburbAt", () => {
  assert.equal(parseSuburbAt({ features: [{ attributes: { suburbname: "GLEBE" } }] }), "Glebe")
  assert.equal(parseSuburbAt({ features: [] }), null)          // water / outside NSW
  assert.equal(parseSuburbAt({ error: { code: 400 } }), null)
  assert.equal(parseSuburbAt(null), null)
})
test("suburbAt returns null on HTTP error, network error and timeout", async () => {
  assert.equal(await suburbAt(0, 0, async () => new Response("", { status: 500 })), null)
  assert.equal(await suburbAt(0, 0, async () => { throw new TypeError("offline") }), null)
  const hang: typeof fetch = (_u, init) =>
    new Promise((_r, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))))
  assert.equal(await suburbAt(0, 0, hang, 20), null)
})
test("suburbAt returns the suburb", async () => {
  const ok: typeof fetch = async () => Response.json({ features: [{ attributes: { suburbname: "GLEBE" } }] })
  assert.equal(await suburbAt(-33.879, 151.185, ok), "Glebe")
})
```

- [ ] **Step 2:** `node --test lib/suburb-at.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3:** Implement the four exports above.
- [ ] **Step 4:** `node --test lib/suburb-at.test.ts`. Expected: all pass.
- [ ] **Step 5:** `git add lib/suburb-at.ts lib/suburb-at.test.ts && git commit -m "feat: look up the NSW suburb at a point"`

### Task 2: Demo bounds filter (`lib/search.ts`)

**Files:**
- Modify: `lib/search.ts` (`Filters`, `defaultFilters`, `filterProperties`)
- Test: `lib/search.test.ts`

**Interfaces:**
- Produces: `export type Bounds = { south: number; west: number; north: number; east: number }`, plus `Filters.bounds: Bounds | null` (default `null`). `filterProperties` keeps a property only when `south <= lat <= north && west <= lng <= east` (inclusive) while `bounds` is set.

- [ ] **Step 1: Failing test** in `lib/search.test.ts`:

```ts
test("filterProperties keeps only properties inside bounds (edges inclusive)", () => {
  const b = { south: -34, west: 151, north: -33, east: 152 }
  const inside = prop({ id: "in", lat: -33.5, lng: 151.5 })
  const edge = prop({ id: "edge", lat: -33, lng: 152 })
  const outside = prop({ id: "out", lat: -32.9, lng: 151.5 })
  const ids = filterProperties([inside, edge, outside], { ...defaultFilters, bounds: b }).map((p) => p.id)
  assert.deepEqual(ids, ["in", "edge"])
  assert.equal(defaultFilters.bounds, null)
})
```

- [ ] **Step 2:** `node --test lib/search.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Add `Bounds`, `bounds` and the clause in `filterProperties`.
- [ ] **Step 4:** `node --test lib/search.test.ts`. Expected: pass. Also run `pnpm test` (`defaultFilters` is used elsewhere).
- [ ] **Step 5:** `git add lib/search.ts lib/search.test.ts && git commit -m "feat: bounds filter for demo listings"`

### Task 3: Store action `searchThisArea` (`lib/store.tsx`)

**Files:**
- Modify: `lib/store.tsx`: context type (~line 90–110), `setFilters` (~230), `setLiveQuery` (~239), the live-load effect (~271–301) and both context value objects (~494 and ~548)

**Interfaces:**
- Consumes: `suburbAt` (Task 1), `Bounds` (Task 2).
- Produces on `useN3X7()`: `searchThisArea(center: [number, number], bounds: Bounds): Promise<"ok" | "none">`.

Behaviour:
- Demo: `setFiltersState(prev => ({ ...prev, suburb: null, bounds }))`, no flyTarget, return `"ok"`.
- Live: `const suburb = await suburbAt(...center)`. If null, return `"none"`. Otherwise set `noFlyRef.current = true` and call `setLiveQueryState(prev => ({ ...prev, suburb, page: 0 }))`. This is a new object even when the suburb is the same, so it always reloads. Return `"ok"`.
- In the live-load effect, fly only when `!noFlyRef.current`, then reset `noFlyRef.current = false` once the load settles (success or error, when not cancelled).
- The public `setLiveQuery` sets `noFlyRef.current = false` (search bar, paging and filters fly as before).
- `setFilters`: when `"suburb" in patch`, also set `bounds: null`, so picking a suburb drops the area filter.

- [ ] **Step 1:** Implement the above.
- [ ] **Step 2:** `pnpm exec tsc --noEmit`. Expected: no new errors. Save the error list before the change (`pnpm exec tsc --noEmit > /tmp/before.txt`), then diff against it.
- [ ] **Step 3:** `pnpm test`. Expected: all pass.
- [ ] **Step 4:** `git add lib/store.tsx && git commit -m "feat: searchThisArea store action"`

### Task 4: Pill component and map wiring

**Files:**
- Create: `components/search-area-button.tsx`
- Modify: `components/property-map.tsx`: `MapController` (lines 109–139) and render `<SearchAreaButton />` next to `<MapController />` (~line 386)

**Interfaces:**
- Consumes: `searchThisArea` (Task 3), `dataSource` from `useN3X7()`.
- Produces (from `search-area-button.tsx`): `export function markProgrammaticMove(map: L.Map): void` and `export function SearchAreaButton(): JSX.Element | null`.

Behaviour:
- `markProgrammaticMove` flags the map (module-level `WeakSet<L.Map>`). The flag is cleared on that map's next `moveend`. `MapController` calls it right before each of its three `map.flyTo` calls.
- `SearchAreaButton` uses `useMapEvents`: on `dragend` it shows the pill. On `zoomend` it shows the pill unless the map is flagged. It never listens to `moveend` for showing (see Review Focus 1).
- States: `hidden | ready | searching | none`. Clicking in `ready` → `searching` (text `Searching…`, `Loader2` spinning), calls `searchThisArea([c.lat, c.lng], { south, west, north, east })` from `map.getCenter()`/`map.getBounds()`. `"ok"` → hidden. `"none"` → text `No suburb here`, then hidden after 2500 ms (clear the timer on unmount). The pill resets to hidden when `dataSource` changes.
- Look: centred at the top (`absolute top-4 left-1/2 -translate-x-1/2 z-[500]`), `glass rounded-full px-4 py-2 text-sm font-medium`, lucide `Search` icon + `Search this area`. Stop click propagation to the map (`L.DomEvent.disableClickPropagation` on the element's ref).

- [ ] **Step 1:** Implement the component and wiring.
- [ ] **Step 2:** `pnpm exec tsc --noEmit` (no new errors) and `pnpm test` (pass).
- [ ] **Step 3: Browser check** (`pnpm dev`, Chrome via claude-in-chrome, signed in). Check each of these:
  - The pill is hidden on load and after resizing the window.
  - Live: drag to Marrickville → the pill shows → click → `Searching…` → the list header shows Marrickville, and the map does **not** jump.
  - Live: zoom with +/− → the pill shows.
  - Live: type "Glebe" in the search bar → the map flies to the results, and no pill appears after the fly.
  - Live: drag over the harbour/ocean → click → `No suburb here` → it disappears.
  - Demo: drag so that only part of Glebe is in view → click → the list and markers shrink to what's in view. Then picking a suburb in the filters brings back the full suburb list.
  - If browser automation fails, say so and list these items as not visually verified.
- [ ] **Step 4:** `git add components/search-area-button.tsx components/property-map.tsx && git commit -m "feat: Search this area button on the map"`

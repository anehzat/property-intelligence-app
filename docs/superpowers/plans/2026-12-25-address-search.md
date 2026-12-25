# Address Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Typing a street address in the search bar suggests NSW addresses; picking one flies the map there, pins it and loads that suburb's live listings. The fixed suburb list goes.

**Architecture:** A pure `lib/address-search.ts` builds and parses queries against the NSW Spatial Services address layer (browser fetch, CORS allowed, same pattern as `lib/suburb-at.ts`). The store gains `addressPin` and `goToAddress()`, which reuses `suburbAt()` to turn the point into a Cotality suburb query. The search bar shows debounced address results instead of `LIVE_SUBURBS`.

**Tech Stack:** Next.js 16 / React 19 client components, react-leaflet, Node 24 `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-25-address-search-design.md`

**Worktree:** `/Users/nguyenngoctrong/Sites/eronka/n3x7-address-search` on `feat/address-search` (off `main`). Run every command there.

## Global Constraints

- Endpoint: `https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Geocoded_Addressing_Theme/FeatureServer/1/query`, params `where=address LIKE '<TEXT>%'`, `outFields=address`, `returnGeometry=true`, `outSR=4326`, `orderByFields=address`, `resultRecordCount=5`, `f=json`. Geometry comes back as `{ x: lng, y: lat }`.
- NSW stores addresses uppercase, unit as `3/32 …`, e.g. `32 ENGLAND AVENUE MARRICKVILLE`, `1A/232 GLEBE POINT ROAD GLEBE`.
- At most 5 suggestions. Address pin zoom 17. Debounce ~250 ms. Min ~6 characters before querying.
- No API/Lambda change. `defaultLiveQuery.suburb` stays `"Sydney CBD"`. `exampleSearches` stays for the demo/AI flags.
- `lib/` modules imported by tests: `import type` for local types, runtime imports with `.ts` extension.
- Type-check with `pnpm exec tsc --noEmit` (build ignores type errors).

## Review Focus

1. **Saint names vs "St"**: "32 King St St Peters" and "12 St Johns Rd Glebe" must become `32 KING STREET ST PETERS` and `12 ST JOHNS ROAD GLEBE`. Only the first abbreviation token after the number and at least one street-name word is expanded. Test in Task 1.
2. **Stale responses**: typing "32 Eng" then quickly "32 England Ave" must never show results for the older text. Search bar keeps a request counter and ignores older replies (Task 3, browser-checked).
3. **Suburb lookup fails** (`suburbAt` returns null, timeout, ocean point): pin and map stay at the address, the listings are untouched, and the bar shows "Found the address, but couldn't work out its suburb." Task 2.
4. **Race with another search**: a suburb search or "Search this area" started while `goToAddress`'s suburb lookup is pending wins; the late lookup must not overwrite it. Reuse `liveSeqRef` (Task 2).
5. **Hostile/oversized input**: `'`, `%`, `_`, `;` and 500-char text must not break the SQL `where` or send a huge URL: strip characters outside letters/digits/space/`/`/`-`/`'`, double `'`, cap at 100 chars. Test in Task 1.

---

### Task 1: Address lookup module

**Files:**
- Create: `lib/address-search.ts`
- Test: `lib/address-search.test.ts`

**Interfaces:**
- Consumes: `titleCaseSuburb(name: string): string` from `./suburb-at.ts` (works for whole addresses).
- Produces:
  - `export interface AddressHit { label: string; lat: number; lng: number }`
  - `looksLikeAddress(text: string): boolean`
  - `normaliseAddress(text: string): string`
  - `addressSearchUrl(text: string, limit = 5): string`
  - `parseAddressResults(body: unknown): AddressHit[]`
  - `searchAddresses(text: string, fetchFn: typeof fetch = fetch, timeoutMs = 8000): Promise<AddressHit[]>` (never throws; `[]` on error/non-ok/timeout)

- [ ] **Step 1: Write the failing tests** in `lib/address-search.test.ts` (style of `lib/suburb-at.test.ts`):

```ts
test("looksLikeAddress needs a leading street number", () => {
  for (const t of ["32 england avenue", "32a King St", "3/32 England Ave", "3-5 Smith St", " 7 Foo Rd"]) assert.equal(looksLikeAddress(t), true, t)
  for (const t of ["Glebe", "Blacktown near station", "", "32", "Sydney 2000"]) assert.equal(looksLikeAddress(t), false, t)
})

test("normaliseAddress uppercases, expands the street type and drops NSW/postcode", () => {
  assert.equal(normaliseAddress("32 england ave, marrickville NSW 2204"), "32 ENGLAND AVENUE MARRICKVILLE")
  assert.equal(normaliseAddress("32  England   Av"), "32 ENGLAND AVENUE")
  assert.equal(normaliseAddress("10 Glebe Point Rd Glebe"), "10 GLEBE POINT ROAD GLEBE")
  assert.equal(normaliseAddress("5 Stanmore Rd"), "5 STANMORE ROAD") // whole words only
})

test("normaliseAddress keeps saint names", () => {
  assert.equal(normaliseAddress("32 King St St Peters"), "32 KING STREET ST PETERS")
  assert.equal(normaliseAddress("12 St Johns Rd Glebe"), "12 ST JOHNS ROAD GLEBE")
})

test("normaliseAddress makes input safe for the where clause", () => {
  assert.equal(normaliseAddress("1 O'Connell St"), "1 O''CONNELL STREET")
  assert.equal(normaliseAddress("1 Foo%_; St"), "1 FOO STREET")
  assert.ok(normaliseAddress("1 " + "a".repeat(500)).length <= 100)
})

test("addressSearchUrl", () => {
  const u = new URL(addressSearchUrl("32 england ave"))
  assert.match(u.pathname, /NSW_Geocoded_Addressing_Theme\/FeatureServer\/1\/query$/)
  assert.equal(u.searchParams.get("where"), "address LIKE '32 ENGLAND AVENUE%'")
  assert.equal(u.searchParams.get("outSR"), "4326")
  assert.equal(u.searchParams.get("resultRecordCount"), "5")
  assert.equal(u.searchParams.get("orderByFields"), "address")
})

test("parseAddressResults title-cases and maps x/y to lng/lat", () => {
  const body = { features: [{ attributes: { address: "32 ENGLAND AVENUE MARRICKVILLE" }, geometry: { x: 151.1631, y: -33.8999 } }] }
  assert.deepEqual(parseAddressResults(body), [{ label: "32 England Avenue Marrickville", lat: -33.8999, lng: 151.1631 }])
  for (const b of [null, {}, { error: { code: 400 } }, { features: [{ attributes: {} }] }, { features: [{ attributes: { address: "X" }, geometry: { x: "a" } }] }])
    assert.deepEqual(parseAddressResults(b), [])
})

test("searchAddresses returns [] on failure", async () => {
  assert.deepEqual(await searchAddresses("32 england", async () => new Response("", { status: 500 })), [])
  assert.deepEqual(await searchAddresses("32 england", async () => { throw new Error("net") }), [])
})
```

- [ ] **Step 2: Run** `node --test lib/address-search.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement `lib/address-search.ts`.**
  - `looksLikeAddress`: trimmed text matches `^\d+[a-z]?([/-]\d+[a-z]?)?\s+\p{L}` (case-insensitive, Unicode).
  - `normaliseAddress`, in order: NFC, uppercase, replace chars outside `[\p{L}\d /'-]` with space, collapse spaces, trim, drop trailing `\s+\d{4}$` then trailing `\s+NSW$`, expand abbreviations, double `'`, slice to 100.
  - Abbreviation map (whole tokens): ST→STREET, AVE/AV→AVENUE, RD→ROAD, DR→DRIVE, PL→PLACE, CRES→CRESCENT, CT→COURT, PDE→PARADE, HWY→HIGHWAY, LN→LANE, TCE→TERRACE, CL→CLOSE, BVD/BLVD→BOULEVARD, CCT→CIRCUIT, ESP→ESPLANADE. Expand only the first token at index ≥ 2 (index 0 is the number) that is in the map; leave every other token as typed.
  - `searchAddresses`: same AbortController/timeout/try-catch shape as `suburbAt`.

- [ ] **Step 4: Run** `node --test lib/address-search.test.ts`. Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/address-search.ts lib/address-search.test.ts
git commit -m "feat: NSW address lookup for the search bar"
```

### Task 2: Store `goToAddress` and the map pin

**Files:**
- Modify: `lib/store.tsx` (context type near line 95; `setLiveQuery` ~253; `searchThisArea` ~322; `signOut` ~465)
- Modify: `components/property-map.tsx` (render pin after `</MarkerClusterGroup>` ~394)

**Interfaces:**
- Consumes: `AddressHit` (Task 1, `import type`), `suburbAt` from `./suburb-at`.
- Produces on `useN3X7()`:
  - `addressPin: AddressHit | null`
  - `goToAddress(hit: AddressHit): Promise<"ok" | "no-suburb">`

- [ ] **Step 1: Add state and `goToAddress` in `lib/store.tsx`.**
  - `const [addressPin, setAddressPin] = useState<AddressHit | null>(null)`.
  - `goToAddress(hit)`: `liveSeqRef.current++` and keep `seq`; set pin; `setFlyTarget({ center: [hit.lat, hit.lng], zoom: 17, key: Date.now() })`; `setDataSource("live")`; `const suburb = await suburbAt(hit.lat, hit.lng)`; if `liveSeqRef.current !== seq` return `"ok"`; if `!suburb` return `"no-suburb"`; else `noFlyRef.current = true` and `setLiveQueryState((p) => ({ ...p, suburb, page: 0 }))`, return `"ok"`.
  - Clear the pin (`setAddressPin(null)`) in `setLiveQuery`, at the start of `searchThisArea`, and in `signOut`. `goToAddress` must not call `setLiveQuery` (it would clear the pin and reset `noFlyRef`).
  - Add both to the context type and the value object(s) (there are two value blocks, ~540 and ~595; add to both if both are the provider value).

- [ ] **Step 2: Render the pin in `components/property-map.tsx`** outside the cluster group: a `Marker` at `[addressPin.lat, addressPin.lng]` with an `L.divIcon` that is visibly not a listing marker (e.g. white ring with a small solid centre, ~18 px), `zIndexOffset={1000}`, and a permanent-off `Tooltip` showing `addressPin.label`. Show it in both data sources.

- [ ] **Step 3: Verify types and existing tests.** Run `pnpm exec tsc --noEmit && pnpm test`. Expected: no type errors, all tests pass.

- [ ] **Step 4: Commit**

```bash
git add lib/store.tsx components/property-map.tsx
git commit -m "feat: fly to a searched address, pin it and load its suburb"
```

### Task 3: Search bar suggestions; remove the fixed suburb list

**Files:**
- Modify: `components/search-bar.tsx`
- Modify: `lib/live.ts:4-5` (delete `LIVE_SUBURBS` and its comment)
- Modify: `lib/live.test.ts:4,34-37` (drop the import and the `LIVE_SUBURBS` assertion; keep the default-suburb assertion, rename the test to "default live suburb is Sydney CBD")

**Interfaces:**
- Consumes: `looksLikeAddress`, `searchAddresses`, `AddressHit` (Task 1); `goToAddress` (Task 2).

- [ ] **Step 1: Remove `LIVE_SUBURBS`** from `lib/live.ts` and `lib/live.test.ts` as above. In the search bar, `suggestions` becomes `exampleSearches` when `features.ai || features.demo`, otherwise none.

- [ ] **Step 2: Address results in the search bar.**
  - State `hits: AddressHit[]`, `searching: boolean`, and a `reqId` ref.
  - Effect on `query`: if not `looksLikeAddress(query)` or `query.trim().length < 6`, clear hits; else after 250 ms bump `reqId`, call `searchAddresses(query)`, and set hits only if the id still matches. Clear the timer on change/unmount.
  - Dropdown (when `open`), in priority order:
    1. address-like query → header "Addresses"; rows are hits (same row style as today, `MapPin` icon instead of `Search`); while `searching` and no hits show "Searching…"; no hits and not searching → "No NSW address starts with that. Try the full street name."
    2. demo/AI on and no address query → today's `exampleSearches` list.
    3. otherwise, empty query → one muted line "Type an address or suburb"; non-empty suburb text → no dropdown.
  - `pick(hit)`: `setQuery(hit.label)`, close, clear notice, `router.push("/")` if not on `/`, then `goToAddress(hit)`; on `"no-suburb"` set notice "Found the address, but couldn't work out its suburb."
  - `submit(q)`: if `looksLikeAddress(q)`, use the first of current `hits`, or `await searchAddresses(q)` if the hits are for older text / empty; a hit → `pick`; none → continue to today's `routeSearch` path unchanged.

- [ ] **Step 3: Verify.** Run `pnpm exec tsc --noEmit && pnpm test`. Expected: no type errors, all pass.

- [ ] **Step 4: Commit**

```bash
git add components/search-bar.tsx lib/live.ts lib/live.test.ts
git commit -m "feat: address suggestions replace the fixed suburb list"
```

### Task 4: Browser check

- [ ] **Step 1:** `pnpm dev` in the worktree; sign in; on Discover, with Chrome (normal user agent):
  - Empty focused box shows only "Type an address or suburb"; no Blacktown/Quakers Hill/Seven Hills.
  - Type `32 england ave marrickville` → "32 England Avenue Marrickville" suggested; pick it → map at zoom 17 on the pin, listings header shows Marrickville, map does not jump to the listings' centre.
  - Type `32 eng` then quickly finish the address → no flicker of old results.
  - `Glebe` + Enter still loads Glebe and clears the pin; "Search this area" clears the pin.
  - `99999 nowhere st` + Enter → no-address message in the dropdown, then today's suburb routing / no-match notice.
- [ ] **Step 2:** If browser automation fails, say so and list what was not checked visually (per CLAUDE.md).

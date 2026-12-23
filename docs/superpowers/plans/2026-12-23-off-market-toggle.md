# Off-market Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an On market / Off market toggle to the Live list; Off market shows every property matching the current filters minus those currently for sale, with sales history in the drawer.

**Architecture:** The API's `GET /listings` gains `market=off`, which runs Cotality's all-properties locality search and removes ids from a cached set of active for-sale ids. A new `GET /listings/{id}/sales` returns sales history. The front end adds `market` to `LiveQuery`, a toggle after Frontage, and off-market variants of the card and drawer.

**Tech Stack:** TypeScript, Node 24 `node --test`, AWS SAM (Lambda + HTTP API), Next.js 16 / React 19, Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-23-off-market-toggle-design.md`

## Global Constraints

- `market` values: `on` (default) | `off`; anything else → 400 `market must be on or off`.
- Active-id lookup: search A (`otmForSale?activeCampaign=true`), same locality + `pTypes` + `landArea`, `size=20`, **max 10 pages (200 ids)**, cached **10 minutes** per (localityId, types, minLandArea).
- Off-market `total` = C `totalElements` − A `totalElements` (floored at 0); `totalPages` = C's.
- Sales: newest first; `price` null when `isPriceWithheld` or `price` is `0`/missing; Cotality 404 → `{ sales: [] }`; drawer shows up to 5.
- Copy: header `{total} off market in {place}`; toggle labels `On market` / `Off market`; card badge `Off market`; empty list `No off-market properties match these filters.`; drawer empty `No recorded sales`; withheld `Price withheld`.
- `api/src/types.ts` and `lib/types.ts` must stay identical for the shared shapes.
- Lib modules imported by tests: `import type` for local types, `.ts` extensions on runtime imports.
- Plan call (not in spec): each `LiveListing` also carries `market: "on" | "off"` so the card and drawer (including saved listings) know which variant to render.

## Review Focus

1. Switching On→Off while the on-market request is in flight: the old list must not replace the new one (store effect's `cancelled` flag already covers it; Task 5 test pins `listingsUrl` differs so the effect re-runs).
2. A C page where every property is active for sale → empty page but paging still available (Task 2 test).
3. A total larger than C's (A total > C total because of filter mismatch) → total 0, never negative (Task 2 test).
4. Opening a saved off-market listing from another session: drawer must call `/sales`, not `/campaign` (Task 6 uses `l.market`; Task 4 maps `market`).
5. `dataAuth=user` token rejected by search C → existing 502 "Cotality rejected the RP Data token" path, shown as a normal error (Task 3 test).

---

### Task 1: Cotality client — all-properties search and sales history

**Files:**
- Modify: `api/src/cotality.ts`, `api/src/types.ts` (`ListingsQuery`)
- Test: `api/src/cotality.test.ts`

**Interfaces:**
- Produces: `ListingsQuery.market: "on" | "off"`; `allPropertiesPath(localityId: number, q: ListingsQuery): string`; `CotalityClient.searchAll(localityId, q, userToken?) : Promise<unknown>`; `CotalityClient.salesHistory(propertyId, userToken?) : Promise<unknown>`.

- [ ] **Step 1: Write failing tests**

```ts
test("allPropertiesPath has no activeCampaign and keeps the filters", () => {
  assert.equal(
    allPropertiesPath(42, { suburb: "x", types: ["HOUSE"], minLandArea: 500, page: 1, market: "off" }),
    "/search/au/property/locality/42?size=20&page=1&pTypes=HOUSE&landArea=500-",
  )
})
test("salesHistory GETs /property-details/au/properties/{id}/sales", async () => { /* fake fetch records URL */ })
```
Also add `market: "on"` to the existing `searchPath` test inputs.

- [ ] **Step 2:** `cd api && node --test src/cotality.test.ts` → FAIL (not exported).
- [ ] **Step 3:** Implement. Share the filter-param building with `searchPath`; `searchAll` → `get(allPropertiesPath(...))`; `salesHistory` → `get(\`/property-details/au/properties/${id}/sales\`)`.
- [ ] **Step 4:** `cd api && pnpm test` → PASS (fix other test fixtures that build `ListingsQuery` by adding `market: "on"`).
- [ ] **Step 5:** Commit `feat(api): Cotality all-properties search and sales history`.

### Task 2: Off-market listing assembly (active-id cache + mapping)

**Files:**
- Create: `api/src/off-market.ts`, `api/src/off-market.test.ts`
- Modify: `api/src/map.ts`, `api/src/types.ts`, `api/src/map.test.ts`

**Interfaces:**
- Consumes: Task 1 client methods.
- Produces:
  - `LiveListing.market: "on" | "off"`; `ListingsResponse.market: "on" | "off"`; `LiveSale { date: string | null; price: number | null; priceWithheld: boolean; agency: string | null }`; `LiveSales { sales: LiveSale[] }`.
  - `mapListing(raw, place, market = "on")`, `mapSearch(body, place, page, market = "on")`.
  - `mapSales(body: unknown): LiveSales`.
  - `createActiveIds(client: CotalityClient, now = Date.now): (localityId: number, q: ListingsQuery, token?: string) => Promise<{ ids: Set<number>; total: number }>`.
  - `offMarketPage(cBody: unknown, active: { ids: Set<number>; total: number }, place: Place, page: number): ListingsResponse`.

- [ ] **Step 1: Write failing tests** in `off-market.test.ts` / `map.test.ts`:
  - `createActiveIds` pages A until `page.totalPages` reached, stops at 10 calls when totalPages is 15, `total` = A `totalElements` (300).
  - second call within 10 min for the same key makes no client calls; after 10 min + 1 ms it refetches; a different `types` key refetches; a rejected fetch is not cached.
  - `offMarketPage` removes an id present in `active.ids`, sets every listing `market: "off"`, `total` = 762 − 2 = 760, `totalPages` from C; all-active page → `listings: []` with `totalPages` unchanged; A total > C total → `total: 0`.
  - off-market listings have `priceLabel`, `agentName`, `agency`, `image`, `listedAt`, `method` all null (C summary has no `otmForSaleDetail`/photo).
  - `mapSales`: sorts newest first by `contractDate`; `price: 0` → null; `isPriceWithheld: true, price: 900000` → price null, `priceWithheld: true`; missing `saleList` → `{ sales: [] }`; `null` body → `{ sales: [] }`.
  - existing `mapSearch` output now includes `market: "on"` on response and listings.
- [ ] **Step 2:** `cd api && node --test src/off-market.test.ts src/map.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Cache is a module-level-free `Map` inside the closure keyed `${localityId}|${types.join(",")}|${minLandArea}`, storing `{ value, at }`. `date` in `LiveSale` = `contractDate ?? settlementDate`.
- [ ] **Step 4:** Tests PASS.
- [ ] **Step 5:** Commit `feat(api): assemble off-market pages and map sales history`.

### Task 3: Routes, params and template

**Files:**
- Modify: `api/src/params.ts`, `api/src/routes.ts`, `api/src/handler.ts` (module-level `const activeIds = createActiveIds(cotality)` next to `cotality`, passed in deps), `api/template.yaml`
- Test: `api/src/params.test.ts`, `api/src/routes.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `RouteDeps.activeIds?: ReturnType<typeof createActiveIds>` (default `createActiveIds(client)` when absent); `GET /listings?market=off`; `GET /listings/{id}/sales` → `LiveSales`.

- [ ] **Step 1: Write failing tests**
  - `parseListingsQuery({ suburb: "Glebe" }).market === "on"`; `market: "off"` → `"off"`; `market: "sold"` throws `BadRequest("market must be on or off")`.
  - route `GET /listings?market=off` calls `searchAll` (not `searchForSale` for the page), returns 200 with `market: "off"` and the active id removed.
  - route `GET /listings/{id}/sales` → 200 `{ sales: [...] }`; client returns null → 200 `{ sales: [] }`; bad id → 400.
  - `/sales` and off-market listings pass the user token in `dataAuth: "user"` and `undefined` with `?auth=client` for a skip email (mirror the existing campaign token tests).
  - `searchAll` throwing `CotalityError(401, "...", true)` → 502 `Cotality rejected the RP Data token`.
- [ ] **Step 2:** `cd api && node --test src/params.test.ts src/routes.test.ts` → FAIL.
- [ ] **Step 3:** Implement. Add a `Sales` HttpApi event (`/listings/{id}/sales`, GET) next to `Campaign` in `template.yaml`.
- [ ] **Step 4:** `cd api && pnpm test` and `cd api && pnpm exec tsc --noEmit` → PASS / no errors.
- [ ] **Step 5:** Commit `feat(api): market=off listings and sales history route`.

### Task 4: Front-end client (`lib/`)

**Files:**
- Modify: `lib/types.ts` (copy `LiveListing.market`, `ListingsResponse.market`, `LiveSale`, `LiveSales` verbatim from `api/src/types.ts`), `lib/live.ts`
- Test: `lib/live.test.ts`

**Interfaces:**
- Produces: `LiveQuery.market: "on" | "off"`; `defaultLiveQuery.market = "on"`; `salesUrl(base: string, cotalityId: number, clientAuth = false): string`; `isLiveSales(x: unknown): x is LiveSales`.

- [ ] **Step 1: Write failing tests**
  - `listingsUrl(base, { ...defaultLiveQuery })` has no `market` param; with `market: "off"` contains `market=off`; on and off URLs differ.
  - `salesUrl("https://api/", 7)` → `https://api/listings/7/sales`; with `clientAuth` → `…/sales?auth=client`.
  - `isLiveSales({ sales: [] })` true; `isLiveSales({})` and `isLiveSales(null)` false.
- [ ] **Step 2:** `node --test lib/live.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat: live client market param and sales URL`.

### Task 5: Toggle, header and card

**Files:**
- Modify: `components/live-panel.tsx`, `components/live-listing-card.tsx`

**Interfaces:**
- Consumes: `liveQuery.market`, `setLiveQuery({ market })` (resets page to 0 already), `LiveListing.market`.

- [ ] **Step 1:** In `live-panel.tsx`, after the Frontage `<label>`, add a two-button segmented control (`role="group"`, `aria-label="Market"`, each button `aria-pressed`), styled like the selects (`rounded-lg border border-border px-2.5 py-1 text-xs`), active segment `bg-primary/15 text-foreground`.
- [ ] **Step 2:** Header: `${live.total} off market in …` when `q.market === "off"`, else today's `for sale`. Empty state uses the off-market copy when off.
- [ ] **Step 3:** Card: when `l.market === "off"`, no `<img>` block, show an `Off market` badge where the price is, hide the agent line; land, beds/baths/parking, frontage and station distance unchanged.
- [ ] **Step 4:** `pnpm exec tsc --noEmit` → no new errors; `pnpm test` → PASS.
- [ ] **Step 5:** Commit `feat: on/off market toggle and off-market card`.

### Task 6: Drawer sales history

**Files:**
- Modify: `components/live-drawer.tsx`

**Interfaces:**
- Consumes: `salesUrl`, `isLiveSales`, `fetchLive`, `LiveSales`, `l.market`.

- [ ] **Step 1:** When `l.market === "off"`: don't fetch the campaign; fetch `salesUrl(config.apiUrl, l.cotalityId, clientAuth)` with the same loading / error / cancelled pattern. Replace the photo with nothing and the price line with `Off market`.
- [ ] **Step 2:** Render: first sale as `Last sold {date en-AU} · {formatted price | Price withheld} · {agency}`; then up to 4 more rows as a short history; empty → `No recorded sales`. Site checks and `BuildablePatterns` unchanged.
- [ ] **Step 3:** `pnpm exec tsc --noEmit` and `pnpm test` → PASS.
- [ ] **Step 4:** Commit `feat: sales history in off-market drawer`.

### Task 7: Deploy API and verify end to end

- [ ] **Step 1:** Ask the user before deploying; then `./api/deploy-prod.sh` (needs the `n3x7` profile).
- [ ] **Step 2:** `./api/smoke.sh` → passes.
- [ ] **Step 3:** First real off-market call: check C's `propertyStatus` values on a page that includes a known active listing; if it reliably flags for-sale, note it as a follow-up (don't change behaviour in this branch).
- [ ] **Step 4:** `pnpm dev`, sign in, Live · Cotality, Marrickville, House, 500 m²+: toggle Off → header ≈ "760 off market in Marrickville NSW", no card shows a price guide, 32 England Avenue absent; open a card → sales history; toggle On → 2 listings; Frontage filter still narrows the page. Check in Chrome; if browser automation fails, say so and list what was not checked.
- [ ] **Step 5:** Front-end prod deploy (`./deploy-prod.sh`) only when the user asks.

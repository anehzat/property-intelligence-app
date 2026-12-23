# Off-market toggle for Live (Cotality) listings — design

Date: 2026-12-23 · Size: small change (API + front end, one stack deploy)

## Intent

Staff use N3X7 to find development sites. Listed sites are few and every competitor sees them; the edge is spotting a suitable lot *before* it is listed and approaching the owner. The Live list only shows properties for sale today. This adds an **On market / Off market** toggle so the same filters can be run over properties that are not for sale.

## Definition

- **On market** (default): today's behaviour, unchanged.
- **Off market**: every property in the suburb that matches the filters currently set (suburb, House/Unit/Land, Land, Frontage, Near station — whatever values they hold at the time), **minus the properties currently for sale**. It includes never-listed, withdrawn/expired and previously sold properties. The two lists never overlap.
- Owner names and contacts are out of scope (staff use RP Data for that, via the existing deep link).

## What we found (probe, 2026-12-23, production client credentials, Marrickville, House, 500 m²+)

| Cotality search | Total | Notes |
|---|---|---|
| A `…/locality/{id}/otmForSale?activeCampaign=true` (today) | 2 | |
| C `…/locality/{id}` (all properties) | 762 | No photo, no sale data, **no for-sale flag**. Accepts `pTypes`, `landArea`, `size`, `page`. Summary has `propertyStatus`, `isActiveProperty` (meaning not yet checked). |
| D `…/locality/{id}/lastSale` | 593 | Last sale inline, but misses ~170 properties with no recorded sale |
| `/property-details/au/properties/{id}/sales` | 200 | `saleList[]`: contractDate, price, isPriceWithheld, agencyName, zoning |

## Approaches

1. **C minus A, last sale shown only in the drawer (chosen).** Most complete list, including long-held never-sold lots (the most valuable group). ~2 Cotality calls per page (A cached). Cards have no sale price.
2. D minus A. Sale date/price on cards in one call, but drops ~22% of properties — exactly the never-sold ones — and prices are sometimes `0`. Not chosen.
3. C minus A plus a sales call per card. Complete, but +20 Cotality calls per page against the 10 rps cap and quota. Not chosen.

## Design

### API (`api/`)

- `GET /listings` takes `market=on|off` (default `on`; anything else → 400). `ListingsQuery` gains `market`.
- `market=off`:
  - Cotality search C with the same `pTypes`, `landArea`, `size=20`, `page`.
  - The set of active for-sale property ids for the same locality + types + land area, from search A, paging until done, **capped at 10 pages (200 ids)**, cached in Lambda memory per (locality, types, land) for 10 minutes. Remove those ids from the C page.
  - `total` = C total − A total (A's `totalElements` is exact even when capped); `totalPages` = C's. A page can hold fewer than 20 after removal.
  - Builder: first check whether C's `propertyStatus` already marks for-sale properties; if it reliably does, filter on it and skip the A lookup.
- New `GET /listings/{id}/sales` → `LiveSales { sales: { date, price, priceWithheld, agency }[] }`, newest first, from `/property-details/au/properties/{id}/sales`. `price` is null when withheld or `0`. 404 → empty list. Same auth handling (`?auth=client`, user token) as the campaign route. Add the route to `api/template.yaml`.
- `ListingsResponse` gains `market: "on" | "off"`. Off-market listings use the existing `LiveListing` with `priceLabel`, `price`, `method`, `listedAt`, `agentName`, `agency`, `image` all null.
- Keep `api/src/types.ts` and `lib/types.ts` in sync.

### Front end

- `LiveQuery.market: "on" | "off"`, default `"on"`; `listingsUrl` sends `market=off` only when off. Changing it resets to page 0 (as `setLiveQuery` already does). Frontage and Near station filters keep working per page, unchanged.
- **Toggle** in `live-panel.tsx`, directly after the Frontage select: a two-segment control "On market | Off market", same height and border style as the selects.
- **Header line**: "{total} off market in {place}" when off.
- **Card** (`live-listing-card.tsx`), off market: no photo block (or a compact placeholder), an "Off market" badge instead of the price, address, beds/baths/parking, land, frontage, station distance; no agent line.
- **Drawer** (`live-drawer.tsx`), off market: skip the campaign call; instead load `/listings/{id}/sales` and show "Last sold {date} · {price | Price withheld} · {agency}" plus a short sales history (up to 5). Empty → "No recorded sales". Site checks and Pattern Book run as today.
- Empty state copy: "No off-market properties match these filters."
- Cotality logo and disclaimers stay as they are (same data source).

### Tests

- API: `market` parsing (default, `off`, invalid); A-set removal including a property on the page that is active; total subtraction; cap at 10 pages; cache hit/expiry; sales mapping (withheld, `0`, missing fields, 404).
- Front end (`lib/`): `listingsUrl` with `market`; response guard accepts `market`; stale state — switching market while a request is in flight must not show the old list.

## Non-goals

- Owner details, sale price on cards, filtering across all pages, a different map marker style for off-market (same markers for now).

## Risks / open

- The probe used client credentials only. In `dataAuth=user` mode, staff RP Data tokens may not have access to search C or `/sales`; check during the build and show a clear error if not.
- Suburbs with more than 200 active listings for the filter (e.g. Sydney CBD units) may leak a few for-sale properties into the off-market list past the cap.

## Left to the builder

The exact toggle component, card placeholder style, cache structure, and the `propertyStatus` check above.

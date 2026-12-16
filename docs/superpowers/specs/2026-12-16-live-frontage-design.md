# Frontage for Live (Cotality) listings — design

Date: 2026-12-16 · Size: small change

## Intent

Staff use frontage two ways: to **find sites** (filter the list, e.g. "20 m+") and to **check a site** once they open it. Demo listings already have a hand-set `frontage`; Live listings show "—" and the Pattern Book check runs on lot area only. This adds an estimated frontage to Live listings.

## What we found

- Cotality has a frontage field (`GET /property-details/au/properties/{id}/legal` → `legal.frontage`), but on Production it is `0.0` for every NSW, QLD, VIC, WA and TAS listing checked (56). Only SA had real values (3 of 8 in Norwood). No other Property Details endpoint has a width or frontage field.
- NSW Spatial Services `NSW_Land_Parcel_Property_Theme/FeatureServer` has **Lot** (layer 8) and **Road** (layer 6) polygons, answers in ~0.2 s and allows CORS. The `maps.six…/NSW_Cadastre` service used by site checks was timing out on 2026-12-16.
- Prototype on 40 live houses (Blacktown, Marrickville): lot found for 40/40 (lot area matches Cotality land area); a street edge found for 37/40. Mid-block results look right (Blacktown 15–21 m, Marrickville terraces 5–7 m). The 3 misses are new-estate "Glade" lots whose roads aren't in the Road layer yet.

## Approaches

1. **Browser computes it from NSW cadastre (chosen).** Same pattern as site checks. No API change or deploy. ~2 requests per listing to NSW servers.
2. API (`/listings`) enriches each listing, cached in DynamoDB. One source, but slower listings, Cotality quota, a stack deploy and the duplicated types. Not chosen.

Cotality does not filter by frontage, so with either approach the filter only narrows the **current page** of results. Agreed as fine.

## Design

- **`lib/frontage.ts`** (pure + tested, Node-test friendly):
  - Query Lot and Road polygons in a ~50 m envelope around the listing point (portal FeatureServer, `outSR=4326`).
  - Pick the lot containing the point. For each lot edge ≥ 0.5 m, test a point 1.5 m outside its midpoint: inside a Road polygon → street edge.
  - Join consecutive street edges whose bearing turns < 25° into one run (curved and cul-de-sac boundaries).
  - Result: `{ frontage: number | null, otherStreetEdges: number[] }`. `frontage` = longest run, 1 decimal. `null` when there's no lot or no street edge.
  - `frontageFor(lat, lng)`: cached per location for the session, failures dropped so they retry, at most 4 lookups in flight.
- **Scope of listings:** NSW listings of type house or development. Apartments and non-NSW listings show "—" and make no requests.
- **Card (`live-listing-card.tsx`):** "{n} m front" as on demo cards, a small placeholder while loading, nothing when unknown.
- **Drawer (`live-drawer.tsx`):** a Frontage tile ("≈ 18.4 m", or "—"). A note "Estimated from NSW cadastre lot and road boundaries", plus "Also {n} m to another road" when there are other street edges (corner or rear-lane lots). `BuildablePatterns` gets the frontage instead of `null`.
- **Filter (`live-panel.tsx`):** a Frontage select (Any / 10 / 15 / 20 / 25 m+), applied client-side to the loaded page. It drives both the list and the live map markers. While a frontage filter is on, listings whose frontage is unknown or still loading are hidden, with a line "N hidden: frontage unknown". Changing page keeps the filter.
- **Copy:** replace "Frontage … aren't available from Cotality yet" with "Frontage is estimated from NSW cadastre (NSW only). TOD flags aren't available yet."
- **Tests:** mid-block, corner, rear lane, no road, point outside every lot, clockwise and counter-clockwise rings, battle-axe handle; filter with unknown values; cache drops failures.

## Non-goals

- Cotality `/legal` frontage (SA only), and other states.
- Filtering across all pages of a suburb.
- Any change to the API or its types.
- Fixing the `maps.six` timeouts in site checks (separate issue).

## Left to the builder

Exact envelope size, the placeholder style, and the concurrency helper.

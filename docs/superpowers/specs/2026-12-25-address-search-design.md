# Address search in the search bar

## Why

Users want to type a street address ("32 England Avenue Marrickville") and land on that spot, to get closer to the
area they care about. Today every query is treated as a suburb name and sent to Cotality's locality suggest, so an
address is refused or lands on the wrong suburb, and the map only flies to the middle of the suburb's listings.
The fixed "Try a suburb" list (Sydney CBD, Glebe, Blacktown, Quakers Hill, Seven Hills) goes.

## Goals

- Typing an address shows up to 5 matching NSW addresses under the search bar.
- Picking one (or pressing Enter on an address) flies the map to it at street zoom, drops a pin on the address and
  loads that suburb's live listings, without the map then jumping away to the listings' centre.
- Plain suburb searches ("Glebe", "Blacktown near station") keep working exactly as today.
- The hard-coded suggestion list is removed.

## Non-goals

- Opening a property panel or running site checks for an address that isn't for sale (option B; may come later).
- Addresses outside NSW.
- Any API or Lambda change.

## Approaches

1. **NSW Spatial Services address layer, from the browser (picked).** `NSW_Geocoded_Addressing_Theme/FeatureServer/1/query`
   with `where=address LIKE '<TEXT>%'`, `outSR=4326`. Tested: returns `32 ENGLAND AVENUE MARRICKVILLE` at
   -33.8999, 151.1631, and sends `Access-Control-Allow-Origin`. Free, keyless, same pattern as `lib/suburb-at.ts`.
   Prefix match only, so the typed text must start like NSW writes it.
2. Cotality address suggest through our API: better fuzzy matching, but needs a new route, a Lambda deploy,
   Cotality calls per keystroke and a second call for coordinates.
3. Esri World Geocoder: best typo tolerance, but storing/showing results needs a key and a paid plan.

## Design

- **`lib/address-search.ts`** (pure, tested):
  - `looksLikeAddress(text)`: starts with a street number (`32`, `32a`, `3/32`, `3-5`).
  - `normaliseAddress(text)`: uppercase, collapse spaces, drop commas, `NSW` and a trailing postcode, expand common
    abbreviations as whole words (ST→STREET, AVE/AV→AVENUE, RD→ROAD, DR→DRIVE, PL→PLACE, CRES→CRESCENT, CT→COURT,
    PDE→PARADE, HWY→HIGHWAY, LN→LANE, TCE→TERRACE, CL→CLOSE, BVD/BLVD→BOULEVARD, CCT→CIRCUIT, ESP→ESPLANADE), and
    escape `'` for the SQL `where`.
  - `addressSearchUrl(text, limit)` and `parseAddressResults(body)` → `{ label, lat, lng }[]`, label title-cased
    ("32 England Avenue Marrickville"). `searchAddresses()` wraps fetch with a timeout and never throws (returns `[]`).
- **Search bar** (`components/search-bar.tsx`):
  - While the text looks like an address (and is at least ~6 characters), debounce ~250 ms and show the results as
    the dropdown; stale responses are dropped. Header reads "Addresses". No results → "No NSW address starts with
    that. Try the full street name."
  - Not an address → no dropdown, except a one-line hint "Type an address or suburb" when the box is empty and focused.
  - Picking a result or pressing Enter on an address-looking query uses the first result; if there is none, the
    query falls through to today's suburb routing.
- **Store** (`lib/store.tsx`): new `goToAddress({ label, lat, lng })`:
  - sets `addressPin`, flies to it at zoom 17, switches to Live, and looks up the suburb with `suburbAt(lat, lng)`
    (gives `"Marrickville NSW"`), then sets the live query to that suburb with `noFlyRef` so loading the listings
    doesn't move the map away.
  - `addressPin` is cleared by any other search-bar search, by "Search this area" and on sign-out.
- **Map** (`components/property-map.tsx`): renders `addressPin` as a distinct marker (not a score or price marker)
  with the address as a tooltip.
- **Remove** `LIVE_SUBURBS` from `lib/live.ts` and its use in the search bar. `defaultLiveQuery` stays "Sydney CBD".
  `exampleSearches` stays for when the demo/AI flags are on.

## Tests

`lib/address-search.test.ts`: address detection (unit and range numbers, not "Glebe"), abbreviation expansion
(whole words only: "ST" yes, "STANMORE" no), postcode/NSW stripped, quote escaping, oversized input capped,
parsing of empty/error/malformed bodies. Browser check of the full flow on "32 england avenue marrickville".

## Left to the builder

Exact debounce, pin styling, keyboard up/down in the dropdown (nice to have).

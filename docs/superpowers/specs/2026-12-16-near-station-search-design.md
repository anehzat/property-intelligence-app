# Near-station search for Live (Cotality) listings: design

Date: 2026-12-16 · Size: small change

## Intent

In the first client demo, a sentence like "Marrickville TOD with 20m frontage" set the filters and showed listings near the station. That only worked on the three demo suburbs with hand-set flags. Today `features.demo` and `features.ai` are off, so `routeSearch` sends the whole sentence to Cotality as a suburb name, and "Blacktown near station" finds nothing.

Staff want the search to work like the demo again on real listings. They type a suburb plus "near station / metro" and get that suburb's Cotality listings, filtered by distance to the nearest train or metro station. The reason is to find sites with uplift potential near stations, which NSW planning (TOD, LMR mid-rise) measures from stations.

This covers steps 1 and 2 of the review on 2026-12-16. Step 3 (real TOD polygons) and step 4 (search by station name) come later.

## What we found

- NSW Spatial Services `NSW_Transport_Theme/FeatureServer/0` (TransportFacilityPoint) has 517 points named "… RAILWAY STATION". 392 of them are `operationalstatus = 1` (Operational). The layer allows `query` and CORS.
- Sydney Metro stations are in that set (Tallawong, Norwest, Hills Showground, Crows Nest, Victoria Cross, Barangaroo, Gadigal, Waterloo, Sydenham). Nothing marks a station as Metro or Sydney Trains. Light rail stops are not in the set.
- The rest are closed regional stations (`operationalstatus = 6`), and they are dropped.
- Like frontage, Cotality cannot filter by distance, so the filter narrows the **current page** only.

## Approaches

Scope of "station" (agreed: **A**):
- **A. Every operational train and metro station (chosen).** It matches how NSW planning measures distance, and it uses data that already exists.
- B. Sydney Metro only. This needs a hand-kept list of about 30 stations, and it leaves out most of Sydney. Not chosen.
- C. A, plus a "Metro only" toggle. Most work, and nobody needs it yet. Not chosen.

Where the station data comes from (my call):
- **Static snapshot committed as `lib/stations.json` (chosen).** There are no runtime requests, it can be tested offline, and v0 can still edit plain files. Stations rarely change, so a refresh script is enough.
- Query NSW Spatial at runtime. Always current, but it adds a network dependency and needs a failure state for little gain. Not chosen.

## Design

### Station data
- `scripts/fetch-stations.mjs` (run by hand) queries layer 0 with `generalname LIKE '%STATION%' AND operationalstatus = 1`, `outSR=4326`. It writes `lib/stations.json` as `[name, lat, lng][]`, with names title-cased and "Railway Station" shortened to "Station" (e.g. "Blacktown Station"). It sends a normal browser user agent.
- `lib/stations.ts` (pure, tested): `nearestStation(lat, lng) → { name, distanceM }`, using `distanceMeters` from `lib/search.ts`. A linear scan over about 392 points per listing is fast enough for a 20-listing page.

### Step 1: understanding the search
- `parseLiveSearch(text) → { suburb: string | null; nearStationM: number | null }` in `lib/search-route.ts`, tested.
  - Station intent words, in any case: `near`, `close to`, `around`, `walk to`, `gần`, `quanh`, followed by `station`, `train`, `metro`, `rail`, `ga`. A bare `tod` or `transport oriented` also counts.
  - Radius: an explicit "within 500 m" or "1km" in the sentence wins. Otherwise `tod` → 400 m and any other intent → 800 m (the LMR mid-rise distance).
  - The suburb is what is left after removing the intent words and filler (`properties`, `houses`, `for sale`, `in`, `of`, `with`, `nhà`, `bán`, …). It then goes through `liveSuburbQuery` as today.
- `routeSearch` returns `{ kind: "live", suburb, nearStationM }`. If there is station intent but no suburb, it returns `{ kind: "none" }`, and the notice reads: `Add a suburb, e.g. "Blacktown near station".`
- A search with no station intent resets the station filter to Any, so the filters always match what was typed (my call).
- Test sentences: "Blacktown near station", "blacktown gần ga", "Marrickville gần metro", "houses near metro in Rouse Hill", "Glebe TOD", "Seven Hills within 400m of station", "Quakers Hill", "near metro" (→ none). Also check that suburbs containing intent words survive: "Station Street" is not a suburb, but "Rail" must not eat "Railton". Match whole words only.

### Step 2: distance and filter
- Store: `liveNearStationM: number` (0 = Any) with a setter. `visibleLive` applies it together with `liveMinFrontage`, so the list and the map markers stay in sync. Changing page keeps it, like frontage.
- `live-panel.tsx`: a "Near station" select with Any / 400 / 800 / 1200 m. A parsed value that isn't in the list is added to the options, as the demo frontage select already does.
- Card (`live-listing-card.tsx`): "650 m to Blacktown Station", or "1.4 km …" above 1000 m. It shows only when the distance is under 3 km, to avoid noise in regional areas.
- Drawer (`live-drawer.tsx`): a "Nearest station" tile with the name and distance, plus the note "Straight-line distance to the nearest train or metro station (NSW Spatial Services)."
- Copy in `live-panel.tsx`: "TOD flags aren't available yet" stays. Add "Station distance is straight-line, NSW train and metro stations."
- Non-NSW listings: no distance and no tile. With the filter on they are hidden, and the count joins the existing hidden line.

## Non-goals
- Real TOD polygons (step 3) and searching by station name (step 4).
- Light rail and bus stops.
- Walking distance (only straight-line).
- Filtering across all pages of a suburb.
- Any API change.
- Drawing station markers or radius circles on the map.

## Left to the builder
- The exact filler-word list.
- How the hidden-count line words the two reasons.
- Whether the select's label is "Near station" or "Station".

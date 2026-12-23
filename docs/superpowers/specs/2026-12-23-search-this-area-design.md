# Search this area — design

Date: 2026-12-23 · Size: small change

## Intent

Like Google Maps: after you pan or zoom the map, a "Search this area" pill appears at the top. Clicking it
reloads the listings for where you're now looking. Today the only way to change area is to type a suburb into
the search bar.

## Approaches

1. **Suburb at the map's centre (picked).** Look up the suburb under the map centre in the NSW suburb-boundary
   service, then run the normal suburb search. No backend change, and it matches what the search bar does.
   Downside: a view straddling two suburbs searches only the one at the centre.
2. **Exactly the visible box.** Truer to Google Maps, but it needs a Cotality box/radius search (unconfirmed), a
   new API route and a Lambda deploy. A wide view can hold hundreds of results while a page shows at most 20.

## Goals / non-goals

- Goal: one click to search where you're looking, on both maps (Discover and /map share `PropertyMap`).
- Non-goal: searching the exact visible rectangle, multi-suburb results, any API/Lambda change.
- Anti-goal: the map jumping away from where the user panned to, or the pill appearing on its own.

## Design

- **When it shows.** On a `moveend` caused by the user (drag, zoom buttons, scroll). Moves made by the app (`flyTo`
  after a search, or when a listing is opened) don't count. It hides once clicked, and while a search is running
  it shows a spinner ("Searching…").
- **Live.** Query `NSW_Administrative_Boundaries_Theme/FeatureServer/2` (`portal.spatial.nsw.gov.au`) with the map
  centre as a point, reading `suburbname`. Checked on 2026-12-23: it allows `query` and CORS from localhost, and
  returns `GLEBE` for Glebe. The name is title-cased ("GLEBE" → "Glebe") and passed to `setLiveQuery({ suburb })`,
  which keeps the type, land-size and on/off-market filters, resets the page and clears frontage (existing behaviour).
- **No auto-fly after an area search.** The store currently flies to the results' centroid after every live load.
  It skips that when the search came from this button, so the view stays where the user left it. Searches from
  the search bar still fly as they do now.
- **No suburb under the centre** (water, outside NSW, lookup failed): the pill briefly shows "No suburb here",
  with no search.
- **Demo.** The pill filters the demo list and markers to the visible box (the demo data is local).

## Builder's calls

- The pill's styling: reuse the `glass` look of the existing map controls, centred at the top of the map.
- Pure helpers (query URL builder, title-casing, response parsing) go in a `lib/` module with node tests,
  including the water/empty case and an error response.
- Hiding the pill when the listings layer is off is optional.

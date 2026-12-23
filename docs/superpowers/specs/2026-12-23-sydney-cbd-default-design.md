# Default live suburb: Sydney CBD

## Intent
On Discover (Live · Cotality), the Suburb box should start on `Sydney CBD` instead of `Blacktown`, showing that literal text.

## Constraint found
Cotality's locality suggest returns nothing for "Sydney CBD"; "Sydney" returns `Sydney NSW 2000` (localityId 16119) first. Checked against production on 2026-12-23. So the displayed text and the text sent to the API must differ.

## Approaches
1. **Alias in the front end, inside `listingsUrl` (`lib/live.ts`)** (chosen). This is the only place the suburb is sent to the API, so the box, the store and search-bar routes keep `Sydney CBD` and only the request uses `Sydney`. It ships with `./deploy-prod.sh` and needs no API deploy.
2. Alias in the API (`api/src/params.ts`). It would cover any client, but there is only one, and it needs a separate API deploy. Rejected.

## Design
- `defaultLiveQuery.suburb` is `"Sydney CBD"`.
- `lib/live.ts` gets a nickname map `{ "sydney cbd": "Sydney" }`. Keys are matched after lower-casing the input and collapsing whitespace. `listingsUrl` applies the map to the `suburb` param, and unknown text passes through unchanged.
- `LIVE_SUBURBS` becomes `["Sydney CBD", "Glebe", "Blacktown", "Quakers Hill", "Seven Hills"]`.
- The loaded header keeps using Cotality's `place` (e.g. "Sydney NSW 2000"), with no change.
- Tests (`lib/live.test.ts`):
  - "Sydney CBD", "sydney  cbd" and "SYDNEY CBD" all produce `suburb=Sydney`.
  - Other suburbs are unchanged.
  - The default query is `Sydney CBD`.
- Check in the browser: Discover → Live opens with `Sydney CBD` in the box and loads CBD listings.

## Non-goals
Example text in error messages, Demo data, and other nicknames (e.g. "Parramatta CBD"). The map can be extended later.

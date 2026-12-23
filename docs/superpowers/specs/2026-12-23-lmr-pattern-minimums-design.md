# Pattern Book minimums inside vs outside LMR/TOD — design

Date: 2026-12-23 · Size: small change · Status: approved

## Intent

"What you can build" must use the NSW Housing Pattern Book figures that match where the lot is. Each pattern
publishes two sets of lot minimums: one for **low- and mid-rise (LMR) housing areas** and one for **sites outside
LMR areas** (e.g. Row Homes 01: 360 m² / 425 m² at 13 m inside; 600 m² at 15.2 m, or 13 m on corner/rear-lane
sites, outside). Today `lib/pattern-book.ts` holds one set that matches neither (Row Homes 01: 500 m², 13 m), and
live listings don't know their LMR/TOD status, so e.g. 6 David St Marrickville (outside both) shows the wrong list.
The client treats LMR and TOD (the pink and brown map layers) as one "inside" case. Client is unavailable over
Christmas, so the calls below are ours.

## Goals

- Detect inside LMR/TOD vs outside for live listings; show the status in the drawer.
- Store both minimum sets per pattern; filter and display with the set for the lot's location.
- Outside LMR/TOD, keep patterns the zoning may not allow, dimmed with a reason.

## Non-goals / anti-goals

- No legal permissibility verdict. The LEP notes are warnings, like Step 2's restrictions.
- Never overstate: when the area can't be determined, use the stricter outside-LMR minimums and say so.
- No backend changes; must stay a static export v0 can edit.

## Approaches

1. **Sample the NSW LMR `export` image at the lot (chosen).** Render a tiny image of layers 2, 3, 4 around the
   point and read pixel alpha. The service sends CORS headers for our origin, so canvas reads work. Matches exactly
   what the map shows.
2. Compute 800 m walking/straight-line buffers around stations/centres: doesn't match official boundaries.
3. Query only the ePlanning TOD layers (752, 759 in `Planning_Portal_SEPP`): queryable, but there is no LMR area
   layer, so it can't answer the main question.

`identify` and `query` are both disabled on the LMR MapServer (checked).

## Design

- **Detection** (`lib/arcgis.ts` URL builder + a small browser helper): returns `lmr | tod | outside | unknown`.
  Demo listings keep their hand-set `lmr`/`tod` flags.
- **Drawer info box** (live): replace "LMR/TOD flags aren't available" with "In LMR housing area" / "In TOD area"
  / "Outside LMR and TOD" (or "Couldn't check LMR/TOD area").
- **Data**: each pattern gets `lmr` and `outside` minimums: area (per-dwelling-count where the PDF splits it, e.g.
  3 vs 4 dwellings), width, and optional corner/rear-lane width. Source: each pattern's PDF "Requirements and
  adaptations" page. Where a PDF gives only one set, use it for both and note it in a code comment.
- **Fit**: `buildablePatterns(lot, area)` picks the set. Corner/rear-lane width is shown as a note, not applied
  (corner status unknown).
- **Outside LMR/TOD**, by zoning from the existing site checks:
  - Mid-rise: dimmed, "Needs zoning that permits apartments (R3/R4)"; normal when zoning is R3/R4.
  - Terraces, Row Homes, Manor Homes on R2: dimmed, "Only if the council LEP permits multi-dwelling housing".
  - Semis: normal (dual occupancy is permitted in R2 across NSW).
- **Verdict** counts only undimmed designs, e.g. "2 designs fit · 2 need council approval · 1 restriction to check".
- **Unknown area**: outside-LMR minimums plus "Couldn't check LMR/TOD area, showing outside-LMR minimums".

## Left to the builder

Exact pixel-sampling size/tolerance, component structure, copy tweaks, and test layout (pure logic in `lib/`, Node
test runner). Verify 6 David St and a known LMR listing in the browser.

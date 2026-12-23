import { test } from "node:test"
import assert from "node:assert/strict"
import { bedroomBounds, buildablePatterns, caveatFor, designsSummary, formatRange, minimumsFor, offersThreeBed, patterns, smallestMinimums, threeBedLabel } from "./pattern-book.ts"
import type { PlanningArea } from "./planning-area.ts"

type L = { landSize: number | null; frontage: number | null }
const R2 = ["R2 Low Density Residential"]
const R3 = ["R3 Medium Density Residential"]

/** Fit ids, with ":dual" for a terrace design's dual-occupancy option. */
const ids = (lot: L, area: PlanningArea = "lmr", zoning: string[] | null = R3) =>
  buildablePatterns(lot, area, zoning).map((f) => f.pattern.id + (f.variant === "dual-occupancy" ? ":dual" : ""))
const byId = (id: string) => patterns.find((x) => x.id === id)!

test("stores all 17 Pattern Book designs with unique ids and sane ranges", () => {
  assert.equal(patterns.length, 17)
  assert.equal(new Set(patterns.map((p) => p.id)).size, 17)
  for (const p of patterns) {
    for (const k of ["dwellings", "storeys", "fsr", "siteGradient"] as const) {
      assert.ok(p[k].min <= p[k].max, `${p.id} ${k}`)
    }
    assert.ok(p.url.startsWith("https://www.planning.nsw.gov.au/"), p.id)
  }
})

test("every design has LMR and outside minimums with sane ranges", () => {
  for (const p of patterns) {
    for (const set of [p.minimums.lmr, p.minimums.outside, p.dualOcc?.lmr, p.dualOcc?.outside]) {
      if (!set) continue
      for (const r of [set.lotArea, set.lotWidth]) assert.ok(r.min > 0 && r.min <= r.max, p.id)
    }
    assert.ok(p.minimums.outside.lotArea.min >= p.minimums.lmr.lotArea.min, `${p.id} outside is never smaller`)
  }
})

test("Row Homes 01 matches its Revision A PDF", () => {
  const p = byId("row-homes-01")
  assert.deepEqual(p.minimums.lmr.lotArea, { min: 360, max: 425 })
  assert.deepEqual(p.minimums.lmr.lotWidth, { min: 13, max: 13 })
  assert.deepEqual(p.minimums.outside.lotArea, { min: 600, max: 600 })
  assert.deepEqual(p.minimums.outside.lotWidth, { min: 15.2, max: 15.2 })
  assert.equal(p.minimums.outside.cornerWidth, 13)
  assert.equal(p.minimums.outside.fsr, "0.5:1")
})

test("Terraces 01 has 3-terrace and dual-occupancy minimums per area", () => {
  const p = byId("terraces-01")
  assert.deepEqual([p.minimums.lmr.lotArea.min, p.minimums.lmr.lotWidth.min], [500, 15])
  assert.deepEqual([p.minimums.outside.lotArea.min, p.minimums.outside.lotWidth.min], [610, 18])
  assert.deepEqual([p.dualOcc!.lmr.lotArea.min, p.dualOcc!.lmr.lotWidth.min], [425, 12.5])
  assert.deepEqual([p.dualOcc!.outside.lotArea.min, p.dualOcc!.outside.lotWidth.min], [465, 13.7])
})

test("matches the published key metrics for Small Lot Apartments 03", () => {
  const p = byId("small-lot-apartments-03")
  assert.deepEqual(p.dwellings, { min: 9, max: 24 })
  assert.deepEqual(p.minimums.lmr.lotArea, { min: 640, max: 1287 })
  assert.deepEqual(p.minimums.lmr.lotWidth, { min: 16, max: 19.8 })
  assert.deepEqual(p.storeys, { min: 4, max: 6 })
})

test("minimumsFor: lmr and tod use the LMR set; outside and unknown use the outside set", () => {
  const p = byId("manor-homes-01")
  assert.equal(minimumsFor(p, "lmr").lotArea.min, 625)
  assert.equal(minimumsFor(p, "tod").lotArea.min, 625)
  assert.equal(minimumsFor(p, "outside").lotArea.min, 840)
  assert.equal(minimumsFor(p, "unknown").lotArea.min, 840)
})

test("no lot area means nothing can be checked", () => {
  assert.deepEqual(buildablePatterns({ landSize: 0, frontage: 0 }, "lmr", R3), [])
  assert.deepEqual(buildablePatterns({ landSize: null, frontage: 20 }, "lmr", R3), [])
})

test("a small narrow lot fits nothing", () => {
  assert.deepEqual(ids({ landSize: 280, frontage: 9 }), [])
})

test("the same lot fits Row Homes 01 inside LMR but not outside", () => {
  const lot = { landSize: 500, frontage: 14 }
  assert.ok(ids(lot, "lmr", R2).includes("row-homes-01"))
  assert.ok(!ids(lot, "outside", R2).includes("row-homes-01"))
})

test("unknown area uses outside minimums", () => {
  assert.ok(!ids({ landSize: 500, frontage: 14 }, "unknown", R2).includes("row-homes-01"))
})

test("a lot exactly at Terraces 01 LMR minimums fits it", () => {
  const got = ids({ landSize: 500, frontage: 15 })
  assert.ok(got.includes("terraces-01"))
  assert.ok(got.includes("row-homes-01"))
  assert.ok(!got.includes("terraces-03"), "needs 17.1 m width")
  assert.ok(!got.includes("manor-homes-01"), "needs 625 m²")
})

test("width rules a pattern out even when the area fits", () => {
  assert.deepEqual(ids({ landSize: 2000, frontage: 12 }).sort(), ["semis-01", "semis-02", "terraces-04:dual"])
})

test("dual-occupancy option shows only when the terraces option doesn't fit or is dimmed", () => {
  assert.ok(!ids({ landSize: 700, frontage: 20 }, "lmr", R3).includes("terraces-01:dual"))
  assert.ok(ids({ landSize: 450, frontage: 13 }, "lmr", R3).includes("terraces-01:dual"))
  const outR2 = ids({ landSize: 700, frontage: 20 }, "outside", R2)
  assert.ok(outR2.includes("terraces-01") && outR2.includes("terraces-01:dual"))
})

test("6 David St (670 m², 15.1 m, R2) outside LMR", () => {
  const fits = buildablePatterns({ landSize: 670, frontage: 15.1 }, "outside", R2)
  const open = fits.filter((f) => f.caveat === null).map((f) => f.pattern.id + (f.variant === "dual-occupancy" ? ":dual" : ""))
  assert.deepEqual(open.sort(), ["semis-01", "semis-02", "terraces-01:dual", "terraces-02:dual", "terraces-03:dual", "terraces-04:dual"])
  assert.ok(!fits.some((f) => f.pattern.id === "row-homes-01"), "needs 15.2 m outside")
})

test("caveats", () => {
  const mid = byId("small-lot-apartments-01"), row = byId("row-homes-01"), semi = byId("semis-01")
  const apartments = "Needs zoning that permits apartments (R3/R4)"
  const lmrOnly = "Only in LMR and TOD areas"
  const multi = "Only if the council LEP permits multi-dwelling housing"
  assert.equal(caveatFor(mid, "outside", R2), lmrOnly)
  assert.equal(caveatFor(mid, "outside", R3), lmrOnly)
  assert.equal(caveatFor(mid, "unknown", R3), lmrOnly)
  assert.equal(caveatFor(mid, "lmr", R2), apartments)
  assert.equal(caveatFor(mid, "lmr", null), apartments)
  assert.equal(caveatFor(mid, "lmr", ["R2 Low Density Residential", "R4 High Density Residential"]), null)
  assert.equal(caveatFor(mid, "tod", R2), null)
  assert.equal(caveatFor(row, "outside", R2), multi)
  assert.equal(caveatFor(row, "outside", null), multi)
  assert.equal(caveatFor(row, "outside", R3), null)
  assert.equal(caveatFor(row, "lmr", R2), null)
  assert.equal(caveatFor(semi, "outside", R2), null)
})

test("dimmed designs sort after undimmed ones", () => {
  const fits = buildablePatterns({ landSize: 2000, frontage: 30 }, "outside", R2)
  const firstDimmed = fits.findIndex((f) => f.caveat !== null)
  assert.ok(firstDimmed > 0)
  assert.ok(fits.slice(firstDimmed).every((f) => f.caveat !== null))
})

test("unknown frontage checks area only and says so", () => {
  const fits = buildablePatterns({ landSize: 640, frontage: null }, "lmr", R3)
  assert.ok(fits.some((f) => f.pattern.id === "small-lot-apartments-03"))
  assert.ok(fits.every((f) => f.widthUnchecked))
})

test("fitsLargest needs the top of both ranges", () => {
  const one = (lot: { landSize: number; frontage: number }, id: string) =>
    buildablePatterns(lot, "lmr", R3).find((f) => f.pattern.id === id)!
  assert.equal(one({ landSize: 1287, frontage: 19.8 }, "small-lot-apartments-03").fitsLargest, true)
  assert.equal(one({ landSize: 1287, frontage: 19 }, "small-lot-apartments-03").fitsLargest, false)
  assert.equal(one({ landSize: 640, frontage: 21 }, "small-lot-apartments-03").fitsLargest, false)
})

test("undimmed results are sorted by most dwellings first", () => {
  const fits = buildablePatterns({ landSize: 980, frontage: 32 }, "lmr", R3)
  const maxes = fits.map((f) => f.dwellings.max)
  assert.deepEqual(maxes, [...maxes].sort((a, b) => b - a))
  assert.equal(fits[0].dwellings.max, 24)
})

test("smallestMinimums follows the area", () => {
  assert.deepEqual(smallestMinimums("lmr"), { area: 295, width: 11.8 })
  assert.deepEqual(smallestMinimums("outside"), { area: 320, width: 13 })
})

test("formatRange collapses equal ends and adds the unit", () => {
  assert.equal(formatRange({ min: 2, max: 2 }), "2")
  assert.equal(formatRange({ min: 640, max: 1287 }, "m²"), "640–1287 m²")
})

test("non-residential zoning dims every design, dual-occupancy rows included", () => {
  const E4 = ["E4 General Industrial"]
  const msg = "Zoning may not permit housing"
  for (const area of ["outside", "lmr", "tod"] as const) {
    const fits = buildablePatterns({ landSize: 700, frontage: 20 }, area, E4)
    assert.ok(fits.length > 0)
    assert.ok(fits.every((f) => f.caveat === msg), area)
  }
  assert.equal(caveatFor(byId("semis-01"), "outside", ["E3 Productivity Support"]), msg)
  assert.equal(caveatFor(byId("semis-01"), "outside", ["R2 Low Density Residential", "E4 General Industrial"]), null)
  assert.equal(caveatFor(byId("semis-01"), "outside", []), null, "no zoning mapped is not evidence of non-residential")
})

test("designsSummary counts open and dimmed rows without promising approval", () => {
  const fits = buildablePatterns({ landSize: 2000, frontage: 30 }, "outside", R2)
  const open = fits.filter((f) => f.caveat === null).length
  const dimmed = fits.length - open
  assert.equal(designsSummary(fits, true), `${open} designs fit · ${dimmed} may not be allowed`)
  assert.equal(designsSummary([], true), "No design fits")
  assert.equal(designsSummary([], false), "Land size unknown")
  const one = buildablePatterns({ landSize: 450, frontage: 12 }, "lmr", R2)
  assert.equal(designsSummary(one, true), "3 designs fit")
})

test("bedroomBounds reads Pattern Book bedroom labels; Studio counts as 0", () => {
  assert.deepEqual(bedroomBounds("2-4"), { min: 2, max: 4 })
  assert.deepEqual(bedroomBounds("Studio-4"), { min: 0, max: 4 })
  assert.deepEqual(bedroomBounds("0-3"), { min: 0, max: 3 })
  assert.deepEqual(bedroomBounds("3"), { min: 3, max: 3 })
})

test("threeBedLabel keeps only the 3+ bedroom part of a design's range", () => {
  assert.equal(threeBedLabel(byId("semis-02")), "3-4")
  assert.equal(threeBedLabel(byId("row-homes-01")), "3")
  assert.equal(threeBedLabel(byId("manor-homes-01")), "3")
  assert.equal(threeBedLabel(byId("semis-01")), "3-4")
  const small = { ...byId("semis-02"), bedrooms: "1-2" }
  assert.equal(threeBedLabel(small), null)
  assert.equal(offersThreeBed(small), false)
})

test("every Pattern Book design offers a 3+ bedroom option today", () => {
  assert.ok(patterns.every(offersThreeBed))
})

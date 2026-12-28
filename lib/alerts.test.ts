import { test } from "node:test"
import assert from "node:assert/strict"
import {
  listingAlert,
  listingAlertDescription,
  listingAlertTitle,
  MAX_ALERT_SUBURBS,
  normaliseCriteria,
  restoreAlerts,
  suburbAllowance,
  suburbList,
  suburbsInUse,
} from "./alerts.ts"
import { alerts as seed } from "./mock-data.ts"

const glebe = { name: "Glebe", postcode: 2037 }
const marrickville = { name: "Marrickville", postcode: 2204 }
const dulwich = { name: "Dulwich Hill", postcode: 2203 }
const petersham = { name: "Petersham", postcode: 2049 }

test("lists suburbs in plain English", () => {
  assert.equal(suburbList([]), "")
  assert.equal(suburbList([glebe]), "Glebe")
  assert.equal(suburbList([glebe, marrickville]), "Glebe and Marrickville")
  assert.equal(suburbList([glebe, marrickville, dulwich]), "Glebe, Marrickville and Dulwich Hill")
  assert.equal(suburbList([glebe, marrickville, dulwich, petersham]), "Glebe, Marrickville and 2 more")
})

test("writes the title from the criteria", () => {
  assert.equal(
    listingAlertTitle({ suburbs: [glebe], minFrontage: 20, minLandSize: 600 }),
    "Notify me when 20m+ frontage, 600m²+ sites list in Glebe",
  )
  assert.equal(
    listingAlertTitle({ suburbs: [glebe], minFrontage: 0, minLandSize: 1500 }),
    "Notify me when 1,500m²+ sites list in Glebe",
  )
  assert.equal(
    listingAlertTitle({ suburbs: [glebe, marrickville], minFrontage: 0, minLandSize: 0 }),
    "Notify me when new sites list in Glebe and Marrickville",
  )
})

test("names the chosen designs in the title", () => {
  const c = { suburbs: [marrickville], minFrontage: 0, minLandSize: 0 }
  assert.equal(listingAlertTitle(c, ["terraces-01"]), "Notify me when sites that fit Terraces 01 list in Marrickville")
  assert.equal(
    listingAlertTitle({ ...c, minFrontage: 15 }, ["terraces-01", "semis-02"]),
    "Notify me when 15m+ frontage sites that fit Semis 02 or Terraces 01 list in Marrickville",
  )
})

test("writes the description with designs, units and the suburb count", () => {
  assert.equal(
    listingAlertDescription({ suburbs: [glebe, dulwich], minFrontage: 15, minLandSize: 600 }, ["terraces-01"]),
    "New for-sale listings where Terraces 01 fits, with at least 15 m of frontage and at least 600 m² of land, " +
      "in 2 suburbs. Only sent when there's something new.",
  )
  assert.equal(
    listingAlertDescription({ suburbs: [glebe], minFrontage: 0, minLandSize: 0 }),
    "New for-sale listings where any Pattern Book design fits, in 1 suburb. Only sent when there's something new.",
  )
})

test("the suburb cap is per user, across all alerts", () => {
  const a = listingAlert("a", { suburbs: [glebe, marrickville], minFrontage: 0, minLandSize: 0 }, "Weekly")
  const b = listingAlert("b", { suburbs: [marrickville, dulwich], minFrontage: 0, minLandSize: 0 }, "Weekly")
  const zoning = seed.find((x) => x.category === "zoning")!
  assert.deepEqual(suburbsInUse([a, b, zoning]), [glebe, marrickville, dulwich])
  assert.deepEqual(suburbsInUse([a, b], "b"), [glebe, marrickville])
  // Editing b: a uses Glebe and Marrickville; Marrickville is shared with b, so it isn't counted twice.
  assert.equal(suburbAllowance(b.criteria!.suburbs, suburbsInUse([a, b], "b")), 9)
  assert.equal(suburbAllowance([], []), MAX_ALERT_SUBURBS)
  const ten = Array.from({ length: 10 }, (_, i) => ({ name: `S${i}`, postcode: i }))
  assert.equal(suburbAllowance([], ten), 0)
  assert.equal(suburbAllowance([], [...ten, glebe]), 0)
})

test("normalising drops duplicate and blank suburbs and bad sizes", () => {
  const c = normaliseCriteria({
    suburbs: [glebe, { name: " glebe ", postcode: 2037 }, { name: "", postcode: 1 }, { name: "Glebe", postcode: null }],
    minFrontage: -5,
    minLandSize: Number.NaN,
  })
  assert.deepEqual(c, {
    suburbs: [glebe, { name: "Glebe", postcode: null }],
    minFrontage: 0,
    minLandSize: 0,
  })
  assert.equal(normaliseCriteria({ suburbs: [], minFrontage: 14.6, minLandSize: 600.4 }).minFrontage, 15)
})

test("caps an oversized suburb list", () => {
  const many = Array.from({ length: 50 }, (_, i) => ({ name: `Suburb ${i}`, postcode: 2000 + i }))
  assert.equal(normaliseCriteria({ suburbs: many, minFrontage: 0, minLandSize: 0 }).suburbs.length, MAX_ALERT_SUBURBS)
})

test("the seed listing alert names the suburbs it watches", () => {
  const listing = seed.find((a) => a.category === "listing")
  assert.ok(listing?.criteria?.suburbs.length)
  for (const s of listing.criteria.suburbs.slice(0, 2)) assert.ok(listing.title.includes(s.name))
})

test("restoring stored alerts falls back to the seed for anything but a list", () => {
  assert.equal(restoreAlerts(null, seed), seed)
  assert.equal(restoreAlerts({ a: 1 }, seed), seed)
  assert.deepEqual(restoreAlerts([], seed), [])
})

test("restoring drops malformed alerts and rewrites stale listing text", () => {
  const stale = {
    ...listingAlert("x", { suburbs: [glebe], minFrontage: 20, minLandSize: 0 }, "Weekly", { active: false }),
    title: "Old title from a previous version",
  }
  const zoning = seed.find((a) => a.category === "zoning")!
  const out = restoreAlerts([stale, zoning, { id: 1 }, null, { ...zoning, category: "other" }], seed)
  assert.equal(out.length, 2)
  assert.equal(out[0].title, "Notify me when 20m+ frontage sites list in Glebe")
  assert.equal(out[0].active, false)
  assert.equal(out[0].frequency, "Weekly")
  assert.equal(out[1], zoning)
})

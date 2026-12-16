import { test } from "node:test"
import assert from "node:assert/strict"
import { NEED_SUBURB_MESSAGE, noMatchMessage, parseLiveSearch, routeSearch } from "./search-route.ts"
import type { Suburb } from "./types"

const demo = [{ name: "Glebe", center: [0, 0], hasTod: false }] as Suburb[]
const live = { demo: false, ai: false }
const all = { demo: true, ai: true }

test("routeSearch sends any suburb to Cotality when the demo is hidden", () => {
  assert.deepEqual(routeSearch("glebe", demo, live), { kind: "live", suburb: "glebe", nearStationM: 0 })
  assert.deepEqual(routeSearch("Parramatta", demo, live), { kind: "live", suburb: "Parramatta", nearStationM: 0 })
  assert.deepEqual(routeSearch(" seven  hills ", demo, live), { kind: "live", suburb: "seven hills", nearStationM: 0 })
})

test("routeSearch sends demo suburbs to the demo filters when the demo is on", () => {
  assert.deepEqual(routeSearch("Glebe for sale", demo, all), { kind: "demo", patch: { suburb: "Glebe", forSaleOnly: true } })
})

test("routeSearch sends questions to the analyst when it is on", () => {
  assert.deepEqual(routeSearch("Find properties with LMR upside", demo, all), { kind: "ai" })
})

test("routeSearch sends other suburbs to Cotality even with the demo on", () => {
  assert.deepEqual(routeSearch("Parramatta", demo, all), { kind: "live", suburb: "Parramatta", nearStationM: 0 })
})

test("routeSearch reports text that can't be a suburb", () => {
  assert.deepEqual(routeSearch("<script>", demo, live), { kind: "none" })
  assert.deepEqual(routeSearch("x", demo, live), { kind: "none" })
})

test("noMatchMessage asks for a suburb", () => {
  assert.equal(noMatchMessage("<x>"), 'Can\'t search for "<x>". Type a suburb name, e.g. Glebe or Blacktown.')
})

test("parseLiveSearch reads station intent and leaves the suburb", () => {
  assert.deepEqual(parseLiveSearch("Blacktown near station"), { suburb: "Blacktown", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("blacktown gần ga"), { suburb: "blacktown", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("Marrickville gần metro"), { suburb: "Marrickville", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("houses near metro in Rouse Hill"), { suburb: "Rouse Hill", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("nhà bán quanh ga Seven Hills"), { suburb: "Seven Hills", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("Glebe TOD"), { suburb: "Glebe", nearStationM: 400 })
  assert.deepEqual(parseLiveSearch("Quakers Hill"), { suburb: "Quakers Hill", nearStationM: 0 })
  assert.deepEqual(parseLiveSearch("near metro"), { suburb: null, nearStationM: 800 })
})

test("parseLiveSearch radius phrasings", () => {
  assert.equal(parseLiveSearch("Seven Hills within 400m of station").nearStationM, 400)
  assert.equal(parseLiveSearch("Seven Hills within 400m of station").suburb, "Seven Hills")
  assert.equal(parseLiveSearch("Blacktown 500 metres from station").nearStationM, 500)
  assert.equal(parseLiveSearch("Blacktown within 1km of train").nearStationM, 1000)
  assert.equal(parseLiveSearch("Blacktown 1.5 km near station").nearStationM, 1500)
  assert.deepEqual(parseLiveSearch("Blacktown 2148 near station"), { suburb: "Blacktown 2148", nearStationM: 800 })
})

test("parseLiveSearch leaves suburbs that only contain intent letters", () => {
  for (const s of ["Railton", "Garfield", "Toddington", "Station Creek", "Homebush West"]) {
    assert.deepEqual(parseLiveSearch(s), { suburb: s, nearStationM: 0 })
  }
})

test("parseLiveSearch normalizes decomposed Vietnamese", () => {
  assert.deepEqual(parseLiveSearch("Blacktown gần ga".normalize("NFD")), { suburb: "Blacktown", nearStationM: 800 })
})

test("routeSearch carries the radius and asks for a suburb when there is none", () => {
  assert.deepEqual(routeSearch("Blacktown near station", demo, live), { kind: "live", suburb: "Blacktown", nearStationM: 800 })
  assert.deepEqual(routeSearch("near metro", demo, live), { kind: "need-suburb" })
  assert.equal(NEED_SUBURB_MESSAGE, 'Add a suburb, e.g. "Blacktown near station".')
})

test("parseLiveSearch: a frontage number is not the station radius", () => {
  assert.deepEqual(parseLiveSearch("Marrickville TOD with 20m frontage"), { suburb: "Marrickville", nearStationM: 400 })
  assert.deepEqual(parseLiveSearch("Blacktown near station 15m frontage"), { suburb: "Blacktown", nearStationM: 800 })
  assert.equal(parseLiveSearch("Blacktown 3m near station").nearStationM, 800)
  assert.equal(parseLiveSearch("within 0.1m of station Blacktown").nearStationM, 800)
})

test("parseLiveSearch: natural English station phrasings", () => {
  for (const q of [
    "Blacktown near train station",
    "Blacktown near metro station",
    "Blacktown near railway station",
    "Blacktown near stations",
    "Blacktown walking distance to station",
    "Blacktown near the train",
  ]) {
    assert.deepEqual(parseLiveSearch(q), { suburb: "Blacktown", nearStationM: 800 }, q)
  }
})

test("parseLiveSearch: common Vietnamese station phrasings", () => {
  for (const q of ["Blacktown gần nhà ga", "Blacktown gần ga tàu", "Blacktown gần trạm metro", "Blacktown gần tàu", "Blacktown quanh trạm tàu"]) {
    assert.deepEqual(parseLiveSearch(q), { suburb: "Blacktown", nearStationM: 800 }, q)
  }
})

test("parseLiveSearch: punctuation and thousands separators", () => {
  assert.deepEqual(parseLiveSearch("Blacktown, near station"), { suburb: "Blacktown", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("Blacktown near station."), { suburb: "Blacktown", nearStationM: 800 })
  assert.deepEqual(parseLiveSearch("Blacktown within 1,000m of station"), { suburb: "Blacktown", nearStationM: 1000 })
})

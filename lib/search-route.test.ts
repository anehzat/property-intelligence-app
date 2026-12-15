import { test } from "node:test"
import assert from "node:assert/strict"
import { noMatchMessage, routeSearch } from "./search-route.ts"
import type { Suburb } from "./types"

const demo = [{ name: "Glebe", center: [0, 0], hasTod: false }] as Suburb[]
const live = { demo: false, ai: false }
const all = { demo: true, ai: true }

test("routeSearch sends any suburb to Cotality when the demo is hidden", () => {
  assert.deepEqual(routeSearch("glebe", demo, live), { kind: "live", suburb: "glebe" })
  assert.deepEqual(routeSearch("Parramatta", demo, live), { kind: "live", suburb: "Parramatta" })
  assert.deepEqual(routeSearch(" seven  hills ", demo, live), { kind: "live", suburb: "seven hills" })
})

test("routeSearch sends demo suburbs to the demo filters when the demo is on", () => {
  assert.deepEqual(routeSearch("Glebe for sale", demo, all), { kind: "demo", patch: { suburb: "Glebe", forSaleOnly: true } })
})

test("routeSearch sends questions to the analyst when it is on", () => {
  assert.deepEqual(routeSearch("Find properties with LMR upside", demo, all), { kind: "ai" })
})

test("routeSearch sends other suburbs to Cotality even with the demo on", () => {
  assert.deepEqual(routeSearch("Parramatta", demo, all), { kind: "live", suburb: "Parramatta" })
})

test("routeSearch reports text that can't be a suburb", () => {
  assert.deepEqual(routeSearch("<script>", demo, live), { kind: "none" })
  assert.deepEqual(routeSearch("x", demo, live), { kind: "none" })
})

test("noMatchMessage asks for a suburb", () => {
  assert.equal(noMatchMessage("<x>"), 'Can\'t search for "<x>". Type a suburb name, e.g. Glebe or Blacktown.')
})

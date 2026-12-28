import { test } from "node:test"
import assert from "node:assert/strict"
import {
  designDetails,
  designGroups,
  designNames,
  designPhrase,
  groupState,
  normaliseDesignIds,
  toggleDesign,
  toggleGroup,
} from "./designs.ts"
import { patterns } from "./pattern-book.ts"

const groups = designGroups()
const terraces = groups.find((g) => g.kind === "terraces")!
const semis = groups.find((g) => g.kind === "semis")!

test("groups every design once, by kind", () => {
  assert.equal(groups.length, 7)
  assert.equal(groups.flatMap((g) => g.designs).length, patterns.length)
  assert.deepEqual(terraces.designs.map((d) => d.id), ["terraces-01", "terraces-02", "terraces-03", "terraces-04"])
})

test("stored ids: unknown, repeated and non-string ids are dropped", () => {
  assert.deepEqual(normaliseDesignIds(["terraces-01", "nope", "semis-01", "terraces-01", 7, null]), ["semis-01", "terraces-01"])
  assert.deepEqual(normaliseDesignIds("terraces-01"), [])
  assert.deepEqual(normaliseDesignIds(null), [])
})

test("toggling a group selects all of it, then clears it", () => {
  const some = ["terraces-01"]
  assert.equal(groupState(terraces, some), "some")
  const all = toggleGroup(terraces, some)
  assert.equal(groupState(terraces, all), "all")
  assert.deepEqual(toggleGroup(terraces, [...all, "semis-01"]), ["semis-01"])
})

test("toggling one design leaves the rest", () => {
  assert.deepEqual(toggleDesign("terraces-01", ["semis-01"]), ["semis-01", "terraces-01"])
  assert.deepEqual(toggleDesign("semis-01", ["semis-01", "terraces-01"]), ["terraces-01"])
})

test("a fully chosen kind reads as its label", () => {
  const ids = [...semis.designs.map((d) => d.id), "terraces-01"]
  assert.deepEqual(designNames(ids), ["Semis", "Terraces 01"])
  assert.equal(designPhrase(ids), "Semis or Terraces 01")
  assert.equal(designPhrase(["terraces-01"]), "Terraces 01")
  assert.equal(designPhrase(["semis-01", "terraces-01", "row-homes-01", "manor-homes-01"]), "Semis 01, Terraces 01 or 2 more")
  assert.equal(designPhrase([]), "any design")
})

test("details give the architect, both lot minimums and the dual occupancy option", () => {
  const t1 = patterns.find((p) => p.id === "terraces-01")!
  const d = Object.fromEntries(designDetails(t1).map((l) => [l.label, l.value]))
  assert.equal(d.Architect, "Carter Williamson")
  assert.equal(d["Min lot, LMR/TOD"], "500 m², 15 m wide")
  assert.equal(d["Min lot, elsewhere"], "610 m², 18 m wide")
  assert.equal(d["Dual occupancy, LMR/TOD"], "425 m², 12.5 m wide")
})

test("mid-rise details say they apply only in LMR and TOD areas", () => {
  const apt = patterns.find((p) => p.scale === "mid-rise")!
  const lines = designDetails(apt)
  assert.ok(lines.some((l) => l.label === "Min lot" && l.value.endsWith("(LMR/TOD only)")))
  assert.ok(!lines.some((l) => l.label === "Min lot, elsewhere"))
})

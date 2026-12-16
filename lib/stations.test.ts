import { test } from "node:test"
import assert from "node:assert/strict"
import { filterByStation, formatDistance, nearestStation, stationFor, STATIONS } from "./stations.ts"

const tiny: [string, number, number][] = [
  ["Blacktown Station", -33.7687, 150.9063],
  ["Seven Hills Station", -33.7741, 150.9365],
]

test("nearestStation picks the closest and measures metres", () => {
  const r = nearestStation(-33.77, 150.908, tiny)!
  assert.equal(r.name, "Blacktown Station")
  assert.ok(r.distanceM > 150 && r.distanceM < 300, String(r.distanceM))
})

test("nearestStation rejects bad coordinates", () => {
  assert.equal(nearestStation(0, 0, tiny), null)
  assert.equal(nearestStation(NaN, 150.9, tiny), null)
  assert.equal(nearestStation(-33.77, Infinity, tiny), null)
})

test("stationFor skips listings outside NSW but allows an unknown state", () => {
  assert.equal(stationFor({ lat: -37.81, lng: 144.96, state: "VIC" }), null)
  assert.ok(stationFor({ lat: -33.77, lng: 150.908, state: "" }))
  assert.ok(stationFor({ lat: -33.77, lng: 150.908, state: "NSW" }))
})

test("STATIONS snapshot covers metro and train", () => {
  const names = STATIONS.map((s) => s[0])
  for (const n of ["Tallawong Station", "Victoria Cross Station", "Blacktown Station", "Marrickville Station"]) {
    assert.ok(names.includes(n), n)
  }
  assert.ok(STATIONS.length > 300)
  assert.ok(names.every((n) => n.endsWith(" Station")))
})

test("formatDistance", () => {
  assert.equal(formatDistance(647), "650 m")
  assert.equal(formatDistance(1000), "1.0 km")
  assert.equal(formatDistance(1449), "1.4 km")
  assert.equal(formatDistance(996), "1.0 km")
})

test("filterByStation keeps listings within the radius and counts the ones with no station", () => {
  const near = { id: "a", lat: -33.77, lng: 150.908, state: "NSW" }
  const far = { id: "b", lat: -33.7, lng: 150.8, state: "NSW" }
  const vic = { id: "c", lat: -37.81, lng: 144.96, state: "VIC" }
  const bad = { id: "d", lat: 0, lng: 0, state: "NSW" }
  assert.deepEqual(filterByStation([near, far, vic, bad], 0), { visible: [near, far, vic, bad], hiddenNoStation: 0 })
  assert.deepEqual(filterByStation([near, far, vic, bad], 800), { visible: [near], hiddenNoStation: 2 })
})

import { test } from "node:test"
import assert from "node:assert/strict"
import { computeFrontage } from "./frontage.ts"

// Fixtures are drawn in metres around a fixed origin, then converted to [lng, lat].
const LAT0 = -33.78
const LNG0 = 150.9
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110574
type Pt = [number, number]
const toDeg = (pts: Pt[]): number[][] => pts.map(([x, y]) => [LNG0 + x / KX, LAT0 + y / KY])
const ring = (pts: Pt[]): number[][][] => [toDeg([...pts, pts[0]])]
/** Clockwise rectangle, as Esri draws outer rings. */
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  [x0, y0],
  [x0, y1],
  [x1, y1],
  [x1, y0],
]
const at = ([x, y]: Pt) => ({ lat: LAT0 + y / KY, lng: LNG0 + x / KX })
const run = (p: Pt, lots: Pt[][], roads: Pt[][]) => {
  const { lat, lng } = at(p)
  return computeFrontage(lat, lng, lots.map(ring), roads.map(ring))
}

const midLot = rect(0, 0, 15, 40)
const neighbour = rect(15, 0, 30, 40)
const frontRoad = rect(-50, -20, 65, 0)

test("mid-block lot facing one road reports that edge", () => {
  assert.deepEqual(run([7.5, 20], [midLot, neighbour], [frontRoad]), { frontage: 15, otherStreetEdges: [] })
})

test("corner lot reports the longest run and lists the other", () => {
  const sideRoad = rect(-20, -20, 0, 60)
  assert.deepEqual(run([7.5, 15], [rect(0, 0, 15, 30)], [frontRoad, sideRoad]), {
    frontage: 30,
    otherStreetEdges: [15],
  })
})

test("a run that wraps past the ring start is counted once", () => {
  const startsMidRoadEdge: Pt[] = [[7.5, 0], [0, 0], [0, 40], [15, 40], [15, 0]]
  assert.deepEqual(run([7.5, 20], [startsMidRoadEdge, neighbour], [frontRoad]), { frontage: 15, otherStreetEdges: [] })
})

test("same result for clockwise and counter-clockwise rings", () => {
  const ccw = [...midLot].reverse()
  assert.deepEqual(run([7.5, 20], [ccw, neighbour], [frontRoad]), run([7.5, 20], [midLot, neighbour], [frontRoad]))
})

test("a curved road edge joins into one run", () => {
  const curve: Pt[] = [[0, 0]]
  for (const deg of [0, 10, 20, 30]) {
    const [x, y] = curve[curve.length - 1]
    const r = (deg * Math.PI) / 180
    curve.push([x + 5 * Math.cos(r), y + 5 * Math.sin(r)])
  }
  const end = curve[curve.length - 1]
  const lot: Pt[] = [...curve, [end[0], end[1] + 30], [0, 30]]
  const road: Pt[] = [...curve, [end[0], -40], [0, -40]]
  const got = run([10, 15], [lot], [road])
  assert.ok(got.frontage !== null && Math.abs(got.frontage - 20) <= 0.2, `frontage ${got.frontage}`)
  assert.deepEqual(got.otherStreetEdges, [])
})

test("no road next to the lot gives null", () => {
  assert.deepEqual(run([7.5, 20], [midLot, neighbour], [rect(-50, -120, 65, -100)]), {
    frontage: null,
    otherStreetEdges: [],
  })
})

test("point outside every lot gives null", () => {
  assert.equal(run([-5, -5], [midLot, neighbour], [frontRoad]).frontage, null)
})

test("battle-axe handle reports the handle width", () => {
  const battleAxe: Pt[] = [[0, 0], [0, 30], [-10, 30], [-10, 50], [20, 50], [20, 30], [3.5, 30], [3.5, 0]]
  const front = [rect(-20, 0, 0, 30), rect(3.5, 0, 25, 30)]
  assert.deepEqual(run([5, 40], [battleAxe, ...front], [frontRoad]), { frontage: 3.5, otherStreetEdges: [] })
})

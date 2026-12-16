// Estimated street frontage for a lot, from NSW cadastre Lot and Road polygons.
// Cotality's own frontage field is 0 outside SA, so Live listings use this instead.

/** Esri polygon rings, each point [lng, lat]; the first ring is the outer one. */
export type Rings = number[][][]

export interface Frontage {
  /** Longest run of lot boundary facing a road, in metres (1 decimal); null when unknown. */
  frontage: number | null
  /** Other road-facing runs of 3 m or more (corner or rear-lane lots), longest first. */
  otherStreetEdges: number[]
}

const MIN_EDGE_M = 0.5
const PROBE_M = 1.5
const MAX_TURN_DEG = 25
const MIN_OTHER_M = 3

type XY = [number, number]

function inside([x, y]: XY, ring: XY[]): boolean {
  let c = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x1, y1] = ring[i]
    const [x2, y2] = ring[j]
    if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) c = !c
  }
  return c
}

const round1 = (n: number) => Math.round(n * 10) / 10

export function computeFrontage(lat: number, lng: number, lots: Rings[], roads: Rings[]): Frontage {
  const none: Frontage = { frontage: null, otherStreetEdges: [] }
  // Local metres around the listing point.
  const kx = 111320 * Math.cos((lat * Math.PI) / 180)
  const ky = 110574
  const project = (ring: number[][]): XY[] => ring.map(([x, y]) => [(x - lng) * kx, (y - lat) * ky])

  const lot = lots.map((r) => (r[0] ? project(r[0]) : [])).find((r) => r.length >= 3 && inside([0, 0], r))
  if (!lot) return none
  const roadRings = roads.flatMap((r) => r.map(project))

  const pts = lot.slice()
  const [fx, fy] = pts[0]
  const [lx, ly] = pts[pts.length - 1]
  if (fx === lx && fy === ly) pts.pop()
  const n = pts.length

  let area2 = 0
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % n]
    area2 += x1 * y2 - x2 * y1
  }
  // Outward normal: right of travel for a counter-clockwise ring, left for a clockwise one.
  const sgn = area2 > 0 ? 1 : -1

  const edges: { len: number; street: boolean; bearing: number }[] = []
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % n]
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < MIN_EDGE_M) continue
    const nx = ((y2 - y1) / len) * sgn
    const ny = (-(x2 - x1) / len) * sgn
    const probe: XY = [(x1 + x2) / 2 + nx * PROBE_M, (y1 + y2) / 2 + ny * PROBE_M]
    edges.push({
      len,
      street: roadRings.some((r) => inside(probe, r)),
      bearing: (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI,
    })
  }

  const runs: number[] = []
  const firstGap = edges.findIndex((e) => !e.street)
  if (firstGap === -1) {
    if (edges.length) runs.push(edges.reduce((s, e) => s + e.len, 0))
  } else {
    // Start just after a non-street edge so a run crossing the ring's start isn't split or counted twice.
    let prev: (typeof edges)[number] | null = null
    for (let k = 1; k <= edges.length; k++) {
      const e = edges[(firstGap + k) % edges.length]
      if (!e.street) {
        prev = null
        continue
      }
      const turn = prev ? Math.abs(((e.bearing - prev.bearing + 540) % 360) - 180) : Infinity
      if (prev && turn < MAX_TURN_DEG) runs[runs.length - 1] += e.len
      else runs.push(e.len)
      prev = e
    }
  }

  const sorted = runs.map(round1).sort((a, b) => b - a)
  if (!sorted.length) return none
  return { frontage: sorted[0], otherStreetEdges: sorted.slice(1).filter((r) => r >= MIN_OTHER_M) }
}

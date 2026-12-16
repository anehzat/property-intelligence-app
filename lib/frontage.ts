// Estimated street frontage for a lot, from NSW cadastre Lot and Road polygons.
// Cotality's own frontage field is 0 outside SA, so Live listings use this instead.
import type { LiveListing } from "./types"

// NSW Spatial Services parcel theme: layer 8 is Lot, layer 6 is Road. It allows CORS.
export const NSW_PARCELS =
  "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/FeatureServer"
const ENVELOPE_DEG = 0.0005
const MAX_IN_FLIGHT = 4
const REQUEST_TIMEOUT_MS = 8000
// About 20 m around the lot when looking for its roads.
const ROAD_MARGIN_DEG = 0.0002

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
// A run also ends once it has turned this far in total, so a rounded corner splits into its two streets.
const MAX_RUN_TURN_DEG = 45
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
    const turn = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)
    let prev: (typeof edges)[number] | null = null
    let runStart = 0
    for (let k = 1; k <= edges.length; k++) {
      const e = edges[(firstGap + k) % edges.length]
      if (!e.street) {
        prev = null
        continue
      }
      if (prev && turn(e.bearing, prev.bearing) < MAX_TURN_DEG && turn(e.bearing, runStart) <= MAX_RUN_TURN_DEG) {
        runs[runs.length - 1] += e.len
      } else {
        runs.push(e.len)
        runStart = e.bearing
      }
      prev = e
    }
  }

  const sorted = runs.map(round1).sort((a, b) => b - a)
  if (!sorted.length) return none
  return { frontage: sorted[0], otherStreetEdges: sorted.slice(1).filter((r) => r >= MIN_OTHER_M) }
}

/** [xmin, ymin, xmax, ymax] in degrees. */
type Bbox = [number, number, number, number]

/** Polygons of one layer in a WGS84 envelope: by default a small box around the point. */
export function parcelQueryUrl(layer: 6 | 8, lat: number, lng: number, bbox?: Bbox): string {
  const d = ENVELOPE_DEG
  const r = (n: number) => Number(n.toFixed(7))
  const box = bbox ?? [lng - d, lat - d, lng + d, lat + d]
  const params = new URLSearchParams({
    geometry: box.map(r).join(","),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    // A field that exists on both layers; "objectid" makes the Road layer answer 400.
    outFields: "cadid",
    returnGeometry: "true",
    outSR: "4326",
    geometryPrecision: "7",
    f: "json",
  })
  return `${NSW_PARCELS}/${layer}/query?${params}`
}

/** NSW houses and development sites; apartments sit on a shared strata lot. */
export function frontageApplies(l: Pick<LiveListing, "state" | "type">): boolean {
  return l.state === "NSW" && (l.type === "house" || l.type === "development")
}

async function queryRings(url: string, layer: 6 | 8, fetchFn: typeof fetch, timeoutMs: number): Promise<Rings[]> {
  // A hung request becomes an error, which frees its slot and lets the cache drop it.
  const r = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!r.ok) throw new Error(`NSW parcels layer ${layer} responded ${r.status}`)
  const j = (await r.json()) as { features?: { geometry?: { rings?: Rings } }[]; error?: unknown }
  if (j.error || !Array.isArray(j.features)) throw new Error(`NSW parcels layer ${layer} returned an error`)
  return j.features.flatMap((f) => (f.geometry?.rings?.length ? [f.geometry.rings] : []))
}

/** Looks up the lot and nearby roads; throws when either layer can't be read, so a failure isn't taken as "no frontage". */
export async function fetchFrontage(
  lat: number,
  lng: number,
  fetchFn: typeof fetch = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Frontage> {
  const lots = await queryRings(parcelQueryUrl(8, lat, lng), 8, fetchFn, timeoutMs)
  const lot = lots.find((l) => l[0] && inside([lng, lat], l[0] as XY[]))
  if (!lot) return { frontage: null, otherStreetEdges: [] }
  // Roads around the whole lot: a deep site's road can be far from its listing point.
  const xs = lot[0].map((p) => p[0])
  const ys = lot[0].map((p) => p[1])
  const m = ROAD_MARGIN_DEG
  const bbox: Bbox = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m]
  const roads = await queryRings(parcelQueryUrl(6, lat, lng, bbox), 6, fetchFn, timeoutMs)
  return computeFrontage(lat, lng, [lot], roads)
}

let fetchImpl: typeof fetch = (...args) => fetch(...args)
const cache = new Map<string, Promise<Frontage>>()
let inFlight = 0
const waiting: (() => void)[] = []

async function limited<T>(job: () => Promise<T>): Promise<T> {
  // A finishing job hands its slot straight to the next waiter, so the count never exceeds the cap.
  if (inFlight >= MAX_IN_FLIGHT) await new Promise<void>((resolve) => waiting.push(resolve))
  else inFlight++
  try {
    return await job()
  } finally {
    // Newest first: after paging, the current page's lookups run before an old page's.
    const next = waiting.pop()
    if (next) next()
    else inFlight--
  }
}

/** fetchFrontage, remembered per location for the session, at most 4 at once; a failed lookup is dropped so it can be retried. */
export function frontageFor(lat: number, lng: number): Promise<Frontage> {
  const id = `${lat.toFixed(6)},${lng.toFixed(6)}`
  let p = cache.get(id)
  if (!p) {
    p = limited(() => fetchFrontage(lat, lng, fetchImpl))
    p.catch(() => cache.delete(id))
    cache.set(id, p)
  }
  return p
}

/** Test hook: swaps the fetch used by frontageFor and clears its cache. */
export function __setFrontageFetch(fn: typeof fetch): void {
  fetchImpl = fn
  cache.clear()
}

export type FrontageLookup = { status: "loading" } | { status: "ok"; value: Frontage } | { status: "error" }

/**
 * Narrows a loaded page to listings with a known frontage of at least `min` metres.
 * With a filter on, listings whose frontage is loading, failed or unknown are hidden and counted.
 */
export function filterByFrontage<T extends { id: string }>(
  listings: T[],
  lookups: Record<string, FrontageLookup>,
  min: number,
): { visible: T[]; hiddenUnknown: number } {
  if (min <= 0) return { visible: listings, hiddenUnknown: 0 }
  const visible: T[] = []
  let hiddenUnknown = 0
  for (const l of listings) {
    const f = lookups[l.id]
    const value = f?.status === "ok" ? f.value.frontage : null
    if (value === null) hiddenUnknown++
    else if (value >= min) visible.push(l)
  }
  return { visible, hiddenUnknown }
}

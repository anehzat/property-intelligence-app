import { test } from "node:test"
import assert from "node:assert/strict"
import {
  __setFrontageFetch,
  computeFrontage,
  fetchFrontage,
  frontageApplies,
  filterByFrontage,
  frontageFor,
  type FrontageLookup,
  NSW_PARCELS,
  parcelQueryUrl,
} from "./frontage.ts"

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

test("parcelQueryUrl asks for lot or road polygons in a small WGS84 envelope", () => {
  const url = new URL(parcelQueryUrl(8, -33.78, 150.9))
  assert.equal(`${url.origin}${url.pathname}`, `${NSW_PARCELS}/8/query`)
  const q = url.searchParams
  assert.equal(q.get("geometry"), "150.8995,-33.7805,150.9005,-33.7795")
  assert.equal(q.get("geometryType"), "esriGeometryEnvelope")
  assert.equal(q.get("outFields"), "cadid")
  assert.equal(q.get("inSR"), "4326")
  assert.equal(q.get("outSR"), "4326")
  assert.equal(q.get("returnGeometry"), "true")
  assert.equal(new URL(parcelQueryUrl(6, -33.78, 150.9)).pathname.endsWith("/6/query"), true)
})

test("frontageApplies only for NSW houses and development sites", () => {
  assert.equal(frontageApplies({ state: "NSW", type: "house" }), true)
  assert.equal(frontageApplies({ state: "NSW", type: "development" }), true)
  assert.equal(frontageApplies({ state: "NSW", type: "apartment" }), false)
  assert.equal(frontageApplies({ state: "SA", type: "house" }), false)
})

const features = (pts: Pt[][]) => ({ features: pts.map((p) => ({ attributes: { cadid: 1 }, geometry: { rings: ring(p) } })) })
const fakeFetch = (road: unknown = features([frontRoad])) => {
  const urls: string[] = []
  const fn = (async (input: string | URL) => {
    const url = String(input)
    urls.push(url)
    return new Response(JSON.stringify(url.includes("/8/query") ? features([midLot, neighbour]) : road))
  }) as typeof fetch
  return { fn, urls }
}

test("fetchFrontage combines lot and road layers", async () => {
  const { lat, lng } = at([7.5, 20])
  const { fn, urls } = fakeFetch()
  assert.deepEqual(await fetchFrontage(lat, lng, fn), { frontage: 15, otherStreetEdges: [] })
  assert.equal(urls.length, 2)
})

test("fetchFrontage throws when a layer answers with an ArcGIS error", async () => {
  const { lat, lng } = at([7.5, 20])
  await assert.rejects(fetchFrontage(lat, lng, fakeFetch({ error: { code: 400 } }).fn))
})

test("fetchFrontage throws on an HTTP error", async () => {
  const { lat, lng } = at([7.5, 20])
  const fn = (async () => new Response("busy", { status: 503 })) as typeof fetch
  await assert.rejects(fetchFrontage(lat, lng, fn))
})

test("frontageFor drops a failed lookup so the next call retries", async () => {
  const { lat, lng } = at([7.5, 20])
  const good = fakeFetch()
  let calls = 0
  __setFrontageFetch((async (input: string | URL, init?: RequestInit) => {
    calls++
    if (calls === 1) throw new TypeError("network down")
    return good.fn(input, init)
  }) as typeof fetch)
  await assert.rejects(frontageFor(lat, lng))
  assert.deepEqual(await frontageFor(lat, lng), { frontage: 15, otherStreetEdges: [] })
  // 1 failed lot request, then a lot and a road request.
  assert.equal(calls, 3)
  // A successful lookup is cached: no more requests.
  await frontageFor(lat, lng)
  assert.equal(calls, 3)
})

const ok = (frontage: number | null): FrontageLookup => ({ status: "ok", value: { frontage, otherStreetEdges: [] } })
const ids = (r: { visible: { id: string }[] }) => r.visible.map((l) => l.id)

test("filterByFrontage with min 0 keeps every listing", () => {
  const listings = [{ id: "a" }, { id: "b" }]
  const r = filterByFrontage(listings, { a: { status: "loading" } }, 0)
  assert.deepEqual(ids(r), ["a", "b"])
  assert.equal(r.hiddenUnknown, 0)
})

test("filterByFrontage keeps known frontages at or above min", () => {
  const r = filterByFrontage([{ id: "a" }, { id: "b" }, { id: "c" }], { a: ok(20), b: ok(19.9), c: ok(25) }, 20)
  assert.deepEqual(ids(r), ["a", "c"])
  assert.equal(r.hiddenUnknown, 0)
})

test("filterByFrontage counts loading, error, null and missing as unknown", () => {
  const lookups: Record<string, FrontageLookup> = { a: { status: "loading" }, b: { status: "error" }, c: ok(null) }
  const r = filterByFrontage([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], lookups, 10)
  assert.deepEqual(ids(r), [])
  assert.equal(r.hiddenUnknown, 4)
})

test("filterByFrontage ignores lookups for listings not in the list", () => {
  const r = filterByFrontage([{ id: "a" }], { a: ok(12), old: ok(30), stale: { status: "error" } }, 10)
  assert.deepEqual(ids(r), ["a"])
  assert.equal(r.hiddenUnknown, 0)
})

// --- Final review fixes ---

test("rounded corner lot splits its street edges instead of summing them", () => {
  const arc: Pt[] = []
  for (let k = 0; k <= 6; k++) {
    const a = ((180 + 15 * k) * Math.PI) / 180
    arc.push([6 + 6 * Math.cos(a), 6 + 6 * Math.sin(a)])
  }
  // Counter-clockwise: front edge, east side, back, west side street, then the corner arc back to the start.
  const lot: Pt[] = [[6, 0], [15, 0], [15, 30], [0, 30], ...arc.slice(0, -1)]
  const roads = [frontRoad, rect(-20, -20, 0, 60), rect(-20, -20, 6, 6)]
  assert.deepEqual(run([7.5, 15], [lot], roads), { frontage: 28.7, otherStreetEdges: [13.7] })
})

test("fetchFrontage times out a request that never answers", async () => {
  const { lat, lng } = at([7.5, 20])
  const hang = ((_: string | URL, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason))
    })) as typeof fetch
  const started = Date.now()
  await assert.rejects(fetchFrontage(lat, lng, hang, 50))
  assert.ok(Date.now() - started < 1000)
})

test("fetchFrontage looks for roads around the whole lot, not only near the point", async () => {
  // A deep 30 x 200 m site whose listing point is at its centre; the road is 100 m away.
  const deepLot = rect(0, -100, 30, 100)
  const farRoad = rect(-50, -130, 80, -100)
  const envelopeOf = (url: string) => new URL(url).searchParams.get("geometry")!.split(",").map(Number)
  const fn = (async (input: string | URL) => {
    const url = String(input)
    if (url.includes("/8/query")) return new Response(JSON.stringify(features([deepLot])))
    const [xmin, ymin, xmax, ymax] = envelopeOf(url)
    const pts = toDeg(farRoad)
    const xs = pts.map((q) => q[0])
    const ys = pts.map((q) => q[1])
    const hits = Math.min(...xs) <= xmax && Math.max(...xs) >= xmin && Math.min(...ys) <= ymax && Math.max(...ys) >= ymin
    return new Response(JSON.stringify(hits ? features([farRoad]) : { features: [] }))
  }) as typeof fetch
  const { lat, lng } = at([15, 0])
  assert.deepEqual(await fetchFrontage(lat, lng, fn), { frontage: 30, otherStreetEdges: [] })
})

test("frontageFor runs at most 4 lookups at once and starts the newest waiting one first", async () => {
  const pending: { url: string; resolve: () => void }[] = []
  let running = 0
  let maxRunning = 0
  __setFrontageFetch(((input: string | URL) => {
    running++
    maxRunning = Math.max(maxRunning, running)
    return new Promise<Response>((resolve) => {
      pending.push({
        url: String(input),
        resolve: () => {
          running--
          resolve(new Response(JSON.stringify({ features: [] })))
        },
      })
    })
  }) as typeof fetch)
  const tick = () => new Promise((r) => setTimeout(r, 0))
  const lookups = [0, 1, 2, 3, 4, 5].map((i) => frontageFor(-33 - i / 100, 151))
  await tick()
  // 4 lookups started, each asking for its lot first.
  assert.equal(pending.length, 4)
  // Finish the first lookup's lot request; its road request and the next waiting lookup follow.
  pending.shift()!.resolve()
  await tick()
  await tick()
  const lotUrls = pending.filter((p) => p.url.includes("/8/query")).map((p) => new URL(p.url).searchParams.get("geometry"))
  assert.ok(lotUrls.some((g) => g!.includes("-33.05")), "newest waiting lookup (i = 5) should start before i = 4")
  while (pending.length) {
    pending.shift()!.resolve()
    await tick()
    await tick()
  }
  await Promise.all(lookups)
  assert.ok(maxRunning <= 4, `max in flight ${maxRunning}`)
})

import { test } from "node:test"
import assert from "node:assert/strict"
import { LMR_MAPSERVER } from "./arcgis.ts"
import { areaFromFlags, classifyArea, fetchPlanningArea, probeUrl } from "./planning-area.ts"

test("probeUrl asks the LMR export for a tiny image centred on the point", () => {
  const u = new URL(probeUrl(-33.9105, 151.1545, [4]))
  assert.equal(`${u.origin}${u.pathname}`, `${LMR_MAPSERVER}/export`)
  assert.equal(u.searchParams.get("size"), "5,5")
  assert.equal(u.searchParams.get("layers"), "show:4")
  const [w, s, e, n] = u.searchParams.get("bbox")!.split(",").map(Number)
  assert.ok(w < 151.1545 && e > 151.1545 && s < -33.9105 && n > -33.9105)
  assert.ok(Math.abs((w + e) / 2 - 151.1545) < 1e-9 && Math.abs((s + n) / 2 + 33.9105) < 1e-9, "centred")
})

test("classifyArea: tod beats lmr; a failed probe with no hit is unknown", () => {
  assert.equal(classifyArea(true, true), "tod")
  assert.equal(classifyArea(true, false), "lmr")
  assert.equal(classifyArea(false, false), "outside")
  assert.equal(classifyArea(null, false), "unknown")
  assert.equal(classifyArea(false, null), "unknown")
  assert.equal(classifyArea(true, null), "lmr")
  assert.equal(classifyArea(null, true), "tod")
})

test("fetchPlanningArea: opaque centre pixel on the LMR probe → lmr", async () => {
  const fetchFn = (async (url: string) => new Response(url.includes("show%3A4") ? "L" : "T")) as typeof fetch
  const centreAlpha = async (b: Blob) => ((await b.text()) === "L" ? 255 : 0)
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn, centreAlpha }), "lmr")
})

test("fetchPlanningArea: opaque centre pixel on the TOD probe → tod", async () => {
  const fetchFn = (async (url: string) => new Response(url.includes("show%3A4") ? "L" : "T")) as typeof fetch
  const centreAlpha = async (b: Blob) => ((await b.text()) === "T" ? 255 : 0)
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn, centreAlpha }), "tod")
})

test("fetchPlanningArea: transparent on both → outside", async () => {
  const fetchFn = (async () => new Response("x")) as typeof fetch
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn, centreAlpha: async () => 0 }), "outside")
})

test("fetchPlanningArea: HTTP error or decode failure → unknown", async () => {
  const fetchFn = (async () => new Response("x", { status: 403 })) as typeof fetch
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn, centreAlpha: async () => 0 }), "unknown")
  const ok = (async () => new Response("x")) as typeof fetch
  const boom = async () => {
    throw new Error("decode")
  }
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn: ok, centreAlpha: boom }), "unknown")
  const offline = (async () => {
    throw new TypeError("network")
  }) as typeof fetch
  assert.equal(await fetchPlanningArea(-33.9, 151.15, { fetchFn: offline, centreAlpha: async () => 0 }), "unknown")
})

test("areaFromFlags: tod wins, else lmr, else outside", () => {
  assert.equal(areaFromFlags({ lmr: true, tod: true }), "tod")
  assert.equal(areaFromFlags({ lmr: true, tod: false }), "lmr")
  assert.equal(areaFromFlags({ lmr: false, tod: true }), "tod")
  assert.equal(areaFromFlags({ lmr: false, tod: false }), "outside")
})

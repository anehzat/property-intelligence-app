import { test } from "node:test"
import assert from "node:assert/strict"
import type { SiteChecks } from "../../../lib/site-checks.ts"
import type { LiveListing } from "../types.ts"
import { evaluateListing, mapLimit, type EvalDeps } from "./evaluate.ts"

const listing = (over: Partial<LiveListing> = {}): LiveListing => ({
  id: "c-1", cotalityId: 1, address: "1 Test St Marrickville NSW 2204", suburb: "Marrickville", state: "NSW",
  lat: -33.91, lng: 151.15, type: "house", beds: 3, baths: 1, parking: 1, landSize: 500, priceLabel: "$2m",
  price: 2_000_000, method: null, listedAt: null, agentName: null, agency: null, image: null, market: "on", ...over,
})

const checks = (zoning: string[] | null, affected: string[] = []): SiteChecks => ({
  lot: "1/DP1",
  controls: { zoning, fsr: [], height: [], minLot: [] },
  restrictions: (["heritage", "flood", "easement"] as const).map((key) => ({
    key, label: key === "heritage" ? "Heritage" : key === "flood" ? "Flood" : "Easement",
    status: key === "easement" ? "unknown" : affected.includes(key) ? "affected" : "clear", details: [],
  })),
})

const deps = (over: Partial<EvalDeps> = {}): EvalDeps => ({
  area: async () => "lmr",
  frontage: async () => 13,
  checks: async () => checks(["R2 Low Density Residential"]),
  ...over,
})

test("a 500 m² LMR R2 lot with 13 m frontage qualifies with Semis 01 at 3-4 bed", async () => {
  const e = await evaluateListing(listing(), deps())
  assert.equal(e.qualifies, true)
  assert.equal(e.area, "lmr")
  const semis = e.designs.find((d) => d.name === "Semis 01")
  assert.equal(semis?.bedrooms, "3-4")
  assert.equal(semis?.dwellings, "2")
  assert.ok(semis?.url.startsWith("https://www.planning.nsw.gov.au/"))
})

test("unknown land size never qualifies", async () => {
  const e = await evaluateListing(listing({ landSize: null }), deps())
  assert.equal(e.qualifies, false)
  assert.deepEqual(e.designs, [])
})

test("frontage lookup failure still qualifies on area and is flagged", async () => {
  const e = await evaluateListing(listing(), deps({ frontage: async () => { throw new Error("timeout") } }))
  assert.equal(e.frontage, null)
  assert.equal(e.qualifies, true)
  assert.ok(e.flags.includes("Frontage not checked"))
})

test("site checks failure marks listing unchecked", async () => {
  const e1 = await evaluateListing(listing(), deps({ checks: async () => { throw new Error("403") } }))
  assert.equal(e1.checksFailed, true)
  assert.equal(e1.qualifies, false)
  const e2 = await evaluateListing(listing(), deps({ checks: async () => checks(null) }))
  assert.equal(e2.checksFailed, true)
  assert.equal(e2.qualifies, false)
})

test("non-residential zoning dims every design, so the lot does not qualify", async () => {
  const e = await evaluateListing(listing(), deps({ checks: async () => checks(["E4 General Industrial"]) }))
  assert.equal(e.qualifies, false)
  assert.deepEqual(e.designs, [])
})

test("an affected restriction is a flag, not an exclusion", async () => {
  const e = await evaluateListing(listing(), deps({ checks: async () => checks(["R2 Low Density Residential"], ["heritage"]) }))
  assert.equal(e.qualifies, true)
  assert.ok(e.flags.includes("Heritage"))
  assert.ok(!e.flags.includes("Easement"))
})

test("planning area failure uses the stricter outside minimums and is flagged", async () => {
  const e = await evaluateListing(listing({ landSize: 460 }), deps({ area: async () => { throw new Error("x") } }))
  assert.equal(e.area, "unknown")
  assert.ok(e.flags.includes("LMR/TOD not checked"))
  assert.ok(!e.designs.some((d) => d.name === "Semis 01"), "460 m² is below Semis 01 outside minimum (565)")
})

test("mapLimit keeps order and never runs more than the limit at once", async () => {
  let running = 0
  let peak = 0
  const out = await mapLimit([5, 1, 4, 2, 3, 0], 2, async (n) => {
    running++
    peak = Math.max(peak, running)
    await new Promise((r) => setTimeout(r, n))
    running--
    return n * 10
  })
  assert.deepEqual(out, [50, 10, 40, 20, 30, 0])
  assert.equal(peak, 2)
})

test("a strata unit never qualifies: its land size is the whole scheme's lot", async () => {
  for (const address of ["5/27 William Street Leichhardt NSW 2040", "12A/3 Smith St Petersham NSW 2049", "Unit 4 10 King St Marrickville NSW 2204"]) {
    const e = await evaluateListing(listing({ address, landSize: 698 }), deps())
    assert.equal(e.qualifies, false, address)
    assert.ok(e.flags.includes("Strata unit"), address)
  }
  assert.equal((await evaluateListing(listing({ address: "27 William Street Leichhardt NSW 2040" }), deps())).qualifies, true)
  assert.equal((await evaluateListing(listing({ address: "27-29 William Street Leichhardt NSW 2040" }), deps())).qualifies, true)
})

test("restrictions that could not be checked are flagged by name", async () => {
  const c = checks(["R2 Low Density Residential"])
  c.restrictions[0] = { ...c.restrictions[0], status: "unknown" } // heritage query failed
  const e = await evaluateListing(listing(), deps({ checks: async () => c }))
  assert.equal(e.qualifies, true)
  assert.ok(e.flags.includes("Heritage not checked"), e.flags.join())
  assert.ok(!e.flags.some((f) => f.startsWith("Easement")), "easement is always unknown and never flagged")
})

test("unchecked: a lot with land size that NSW lookups could not check", async () => {
  assert.equal((await evaluateListing(listing(), deps({ checks: async () => { throw new Error("403") } }))).unchecked, true)
  assert.equal((await evaluateListing(listing({ landSize: 300 }), deps({ area: async () => { throw new Error("x") } }))).unchecked, true)
  assert.equal((await evaluateListing(listing(), deps())).unchecked, false)
  assert.equal((await evaluateListing(listing({ landSize: null }), deps({ checks: async () => { throw new Error("403") } }))).unchecked, false)
  assert.equal((await evaluateListing(listing({ address: "5/2 X St" }), deps({ checks: async () => { throw new Error("403") } }))).unchecked, false)
})

test("fits lists every clear design with its id and full bedroom range; designs keep the 3+ part", async () => {
  const e = await evaluateListing(listing({ landSize: 700 }), deps({ frontage: async () => 20 }))
  const t1 = e.fits.find((d) => d.id === "terraces-01" && d.variant === "main")
  assert.equal(t1?.bedrooms, "3-4")
  const manorFit = e.fits.find((d) => d.id === "manor-homes-01")
  const manorDesign = e.designs.find((d) => d.id === "manor-homes-01")
  assert.equal(manorFit?.bedrooms, "1-3")
  assert.equal(manorDesign?.bedrooms, "3")
  assert.ok(e.designs.every((d) => e.fits.some((f) => f.id === d.id && f.variant === d.variant)))
})

test("a strata unit or unread zoning has no fits", async () => {
  assert.deepEqual((await evaluateListing(listing({ address: "5/27 William St Marrickville" }), deps())).fits, [])
  assert.deepEqual((await evaluateListing(listing(), deps({ checks: async () => checks(null) }))).fits, [])
})

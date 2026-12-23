import { test } from "node:test"
import assert from "node:assert/strict"
import {
  LIVE_SUBURBS, LiveError, apiSuburb, campaignUrl, defaultLiveQuery, centerOf, fetchLive, isListingsResponse, isLiveSales, listingsUrl, liveMarkerLabel, liveSuburbQuery, salesUrl,
} from "./live.ts"

test("listingsUrl encodes the query", () => {
  assert.equal(
    listingsUrl("https://api.test", { suburb: "Quakers Hill", types: ["HOUSE", "LAND"], minLandArea: 500, page: 1, market: "on" }),
    "https://api.test/listings?suburb=Quakers%20Hill&page=1&types=HOUSE%2CLAND&minLandArea=500",
  )
  assert.equal(
    listingsUrl("https://api.test/", { suburb: "Blacktown", types: [], minLandArea: 0, page: 0, market: "on" }),
    "https://api.test/listings?suburb=Blacktown&page=0",
  )
  assert.equal(
    listingsUrl("https://api.test", { suburb: "Blacktown", types: [], minLandArea: 0, page: 0, market: "on" }, true),
    "https://api.test/listings?suburb=Blacktown&page=0&auth=client",
  )
})

test("apiSuburb maps Sydney CBD to Cotality's Sydney", () => {
  for (const s of ["Sydney CBD", "sydney  cbd", "SYDNEY CBD", " Sydney CBD "]) assert.equal(apiSuburb(s), "Sydney")
  for (const s of ["Sydney", "North Sydney CBD", "Glebe", "Quakers Hill"]) assert.equal(apiSuburb(s), s)
})

test("listingsUrl sends the Cotality name for a nickname", () => {
  assert.equal(
    listingsUrl("https://api.test", { suburb: "Sydney CBD", types: [], minLandArea: 0, page: 0, market: "on" }),
    "https://api.test/listings?suburb=Sydney&page=0",
  )
})

test("default live suburb is Sydney CBD and leads the suggestions", () => {
  assert.equal(defaultLiveQuery.suburb, "Sydney CBD")
  assert.deepEqual([...LIVE_SUBURBS], ["Sydney CBD", "Glebe", "Blacktown", "Quakers Hill", "Seven Hills"])
})

test("campaignUrl", () => {
  assert.equal(campaignUrl("https://api.test", 42), "https://api.test/listings/42/campaign")
  assert.equal(campaignUrl("https://api.test", 42, true), "https://api.test/listings/42/campaign?auth=client")
})

test("isListingsResponse checks the shape", () => {
  assert.equal(isListingsResponse({ suburb: "B", page: 0, total: 0, totalPages: 0, listings: [] }), true)
  assert.equal(isListingsResponse({ listings: "nope" }), false)
  assert.equal(isListingsResponse(null), false)
})

test("centerOf averages coordinates", () => {
  assert.deepEqual(centerOf([{ lat: -33, lng: 150 }, { lat: -34, lng: 151 }] as never), [-33.5, 150.5])
  assert.equal(centerOf([]), null)
})

test("fetchLive surfaces the API error message", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: "Cotality quota exceeded, try later" }), { status: 503 })) as typeof fetch
  try {
    await assert.rejects(
      fetchLive("https://api.test/listings", "tok", isListingsResponse),
      (e) => e instanceof LiveError && e.status === 503 && e.message === "Cotality quota exceeded, try later",
    )
  } finally {
    globalThis.fetch = realFetch
  }
})

test("fetchLive maps 401 to a session-expired message", async () => {
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () => new Response(JSON.stringify({ message: "Unauthorized" }), { status: 401 })) as typeof fetch
  try {
    await assert.rejects(fetchLive("u", "t", isListingsResponse), /Your session has expired/)
  } finally {
    globalThis.fetch = realFetch
  }
})

test("fetchLive rejects unexpected shapes and network failures", async () => {
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = (async () => new Response("{}", { status: 200 })) as typeof fetch
    await assert.rejects(fetchLive("u", "t", isListingsResponse), /Unexpected response/)
    globalThis.fetch = (async () => { throw new TypeError("fetch failed") }) as typeof fetch
    await assert.rejects(fetchLive("u", "t", isListingsResponse), /Can't reach the N3X7 API/)
  } finally {
    globalThis.fetch = realFetch
  }
})

test("liveSuburbQuery passes any suburb-like text to Cotality, tidied", () => {
  assert.equal(liveSuburbQuery("glebe"), "glebe")
  assert.equal(liveSuburbQuery("  Quakers   Hill "), "Quakers Hill")
  assert.equal(liveSuburbQuery("Glebe 2037"), "Glebe 2037")
  assert.equal(liveSuburbQuery("O'Connor ACT"), "O'Connor ACT")
  assert.equal(liveSuburbQuery("Bonnet Bay-Como"), "Bonnet Bay-Como")
})

test("liveSuburbQuery rejects text the API would refuse", () => {
  for (const t of ["", " ", "g", "x".repeat(61), "<script>", "glebe?", "-glebe"]) {
    assert.equal(liveSuburbQuery(t), null, t)
  }
})

test("listingsUrl sends market=off only when off", () => {
  const on = listingsUrl("https://api.test", { ...defaultLiveQuery, suburb: "Glebe" })
  const off = listingsUrl("https://api.test", { ...defaultLiveQuery, suburb: "Glebe", market: "off" })
  assert.equal(defaultLiveQuery.market, "on")
  assert.ok(!on.includes("market="))
  assert.ok(off.includes("market=off"))
  assert.notEqual(on, off)
})

test("salesUrl", () => {
  assert.equal(salesUrl("https://api/", 7), "https://api/listings/7/sales")
  assert.equal(salesUrl("https://api", 7, true), "https://api/listings/7/sales?auth=client")
})

test("isLiveSales", () => {
  assert.equal(isLiveSales({ sales: [] }), true)
  assert.equal(isLiveSales({}), false)
  assert.equal(isLiveSales(null), false)
})

test("liveMarkerLabel says Off market for off-market listings", () => {
  const base = { price: null, method: null, market: "on" as const }
  assert.equal(liveMarkerLabel({ ...base, market: "off" }), "Off market")
  assert.equal(liveMarkerLabel(base), "For sale")
  assert.equal(liveMarkerLabel({ ...base, method: "Auction" }), "Auction")
  assert.equal(liveMarkerLabel({ ...base, price: 1250000 }), "$1.25m")
})

import { test } from "node:test"
import assert from "node:assert/strict"
import { createActiveIds, offMarketPage } from "./off-market.ts"
import type { CotalityClient } from "./cotality.ts"
import type { ListingsQuery } from "./types.ts"

const q: ListingsQuery = { suburb: "Marrickville", types: ["HOUSE"], minLandArea: 500, page: 0, market: "off" }
const place = { suburb: "Marrickville", state: "NSW" }

const summary = (id: number) => ({
  propertySummary: { id, propertyType: "HOUSE", coordinate: { latitude: -33.9, longitude: 151.15 }, address: { singleLineAddress: `${id} St` } },
})
const searchBody = (ids: number[], total: number, totalPages: number) => ({
  _embedded: { propertySummaryList: ids.map(summary) },
  page: { totalElements: total, totalPages },
})

function fakeClient(pages: number, total: number) {
  const calls: number[] = []
  const client = {
    async searchForSale(_l: number, query: ListingsQuery) {
      calls.push(query.page)
      return searchBody([1000 + query.page], total, pages)
    },
  } as unknown as CotalityClient
  return { client, calls }
}

test("createActiveIds pages until the last page and reads the total", async () => {
  const { client, calls } = fakeClient(3, 45)
  const r = await createActiveIds(client, () => 0)(1, q)
  assert.deepEqual(calls, [0, 1, 2])
  assert.deepEqual([...r.ids].sort(), [1000, 1001, 1002])
  assert.equal(r.total, 45)
})

test("createActiveIds stops at 10 pages", async () => {
  const { client, calls } = fakeClient(15, 300)
  const r = await createActiveIds(client, () => 0)(1, q)
  assert.equal(calls.length, 10)
  assert.equal(r.total, 300)
})

test("createActiveIds caches per locality, types and land for 10 minutes", async () => {
  let t = 0
  const { client, calls } = fakeClient(1, 2)
  const active = createActiveIds(client, () => t)
  await active(1, q)
  await active(1, { ...q, page: 4 })
  assert.equal(calls.length, 1, "page is not part of the key")
  t = 10 * 60_000
  await active(1, q)
  assert.equal(calls.length, 1, "still fresh at exactly 10 minutes")
  t = 10 * 60_000 + 1
  await active(1, q)
  assert.equal(calls.length, 2)
  await active(1, { ...q, types: ["LAND"] })
  await active(1, { ...q, minLandArea: 800 })
  await active(2, q)
  assert.equal(calls.length, 5)
})

test("createActiveIds does not cache a failure", async () => {
  let fail = true
  let calls = 0
  const client = {
    async searchForSale() {
      calls++
      if (fail) throw new Error("boom")
      return searchBody([], 0, 0)
    },
  } as unknown as CotalityClient
  const active = createActiveIds(client, () => 0)
  await assert.rejects(active(1, q))
  fail = false
  await active(1, q)
  assert.equal(calls, 2)
})

test("createActiveIds always asks Cotality from page 0 with the query's filters", async () => {
  const seen: ListingsQuery[] = []
  const client = {
    async searchForSale(_l: number, query: ListingsQuery) {
      seen.push(query)
      return searchBody([], 0, 1)
    },
  } as unknown as CotalityClient
  await createActiveIds(client, () => 0)(1, { ...q, page: 7 })
  assert.equal(seen[0].page, 0)
  assert.deepEqual(seen[0].types, ["HOUSE"])
  assert.equal(seen[0].minLandArea, 500)
})

test("offMarketPage removes active ids and subtracts the active total", () => {
  const r = offMarketPage(searchBody([1, 2, 3], 762, 39), { ids: new Set([2]), total: 2 }, place, 0)
  assert.deepEqual(r.listings.map((l) => l.cotalityId), [1, 3])
  assert.ok(r.listings.every((l) => l.market === "off"))
  assert.equal(r.total, 760)
  assert.equal(r.totalPages, 39)
  assert.equal(r.market, "off")
})

test("offMarketPage keeps paging when every property on the page is for sale", () => {
  const r = offMarketPage(searchBody([1, 2], 40, 2), { ids: new Set([1, 2]), total: 2 }, place, 1)
  assert.deepEqual(r.listings, [])
  assert.equal(r.totalPages, 2)
  assert.equal(r.page, 1)
})

test("offMarketPage never reports a negative total", () => {
  const r = offMarketPage(searchBody([1], 5, 1), { ids: new Set(), total: 9 }, place, 0)
  assert.equal(r.total, 0)
})

test("createActiveIds fetches the remaining pages up to 3 at a time", async () => {
  let inFlight = 0
  let peak = 0
  const client = {
    async searchForSale(_l: number, query: ListingsQuery) {
      inFlight++
      peak = Math.max(peak, inFlight)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      return searchBody([2000 + query.page], 300, 15)
    },
  } as unknown as CotalityClient
  const r = await createActiveIds(client, () => 0)(1, q)
  assert.equal(r.ids.size, 10)
  assert.equal(peak, 3)
})

import { test } from "node:test"
import assert from "node:assert/strict"
import type { CotalityClient } from "../cotality.ts"
import type { ListingsQuery } from "../types.ts"
import { collectAll, collectSuburb, MAX_PAGES } from "./collect.ts"

const summary = (id: number) => ({
  propertySummary: { id, coordinate: { latitude: -33.9, longitude: 151.1 }, propertyType: "HOUSE", attributes: { landArea: 400 } },
})
const pageBody = (ids: number[], page: number, totalPages: number, total = ids.length) => ({
  _embedded: { propertySummaryList: ids.map(summary) },
  page: { number: page, totalPages, totalElements: total },
})

function fakeClient(opts: {
  pages?: Record<number, number[]>
  totalPages?: number
  allTotal?: number
  failLocality?: string
  localityName?: (q: string) => string
}) {
  const calls: ListingsQuery[] = []
  const client = {
    async suggestLocality(q: string) {
      if (q === opts.failLocality) throw new Error("boom")
      return { localityId: 7, name: opts.localityName?.(q) ?? q }
    },
    async searchForSale(_id: number, q: ListingsQuery) {
      calls.push(q)
      if (q.types.length === 0) return pageBody([], 0, 1, opts.allTotal ?? 0)
      return pageBody(opts.pages?.[q.page] ?? [], q.page, opts.totalPages ?? 1)
    },
  } as unknown as CotalityClient
  return { client, calls }
}

test("pages HOUSE,LAND until the last page and reads the all-types total", async () => {
  const { client, calls } = fakeClient({ pages: { 0: [1, 2], 1: [3], 2: [4] }, totalPages: 3, allTotal: 59 })
  const r = await collectSuburb(client, "Marrickville NSW 2204")
  assert.equal(r.error, null)
  assert.equal(r.total, 59)
  assert.deepEqual(r.searched.map((l) => l.cotalityId), [1, 2, 3, 4])
  const typed = calls.filter((c) => c.types.length)
  assert.deepEqual(typed.map((c) => c.page), [0, 1, 2])
  assert.deepEqual(typed[0].types, ["HOUSE", "LAND"])
  assert.equal(typed[0].minLandArea, 0, "no land filter, so lots with unknown land size are still counted")
})

test("stops at the page cap on an oversized result", async () => {
  const pages = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [i, [i]]))
  const { client, calls } = fakeClient({ pages, totalPages: 500 })
  const r = await collectSuburb(client, "Leichhardt NSW 2040")
  assert.equal(calls.filter((c) => c.types.length).length, MAX_PAGES)
  assert.equal(r.searched.length, MAX_PAGES)
})

test("de-duplicates a listing repeated across pages", async () => {
  const { client } = fakeClient({ pages: { 0: [1, 2], 1: [2, 3] }, totalPages: 2 })
  const r = await collectSuburb(client, "Petersham NSW 2049")
  assert.deepEqual(r.searched.map((l) => l.cotalityId), [1, 2, 3])
})

test("a locality Cotality resolves to a different suburb is an error, not wrong data", async () => {
  const { client } = fakeClient({ localityName: () => "Marrickville Metro NSW 2204" })
  const r = await collectSuburb(client, "Marrickville NSW 2204")
  assert.match(r.error ?? "", /Marrickville Metro/)
  assert.deepEqual(r.searched, [])
})

test("collectAll keeps other suburbs when one fails", async () => {
  const { client } = fakeClient({ pages: { 0: [1] }, failLocality: "Dulwich Hill NSW 2203" })
  let n = 0
  const search = client.searchForSale.bind(client)
  client.searchForSale = async (id: number, q: ListingsQuery) => {
    const body = (await search(id, q)) as ReturnType<typeof pageBody>
    if (q.types.length) body._embedded.propertySummaryList = [summary(++n)]
    return body
  }
  const rs = await collectAll(client, ["Marrickville NSW 2204", "Dulwich Hill NSW 2203", "Petersham NSW 2049"])
  assert.deepEqual(rs.map((r) => r.suburb), ["Marrickville NSW 2204", "Dulwich Hill NSW 2203", "Petersham NSW 2049"])
  assert.equal(rs[1].error, "boom")
  assert.equal(rs[0].searched.length, 1)
  assert.equal(rs[2].searched.length, 1)
})

test("collectAll lists a property once, under the first suburb that returned it", async () => {
  const { client } = fakeClient({ pages: { 0: [1, 2] } })
  const rs = await collectAll(client, ["Marrickville NSW 2204", "Petersham NSW 2049"])
  assert.deepEqual(rs[0].searched.map((l) => l.cotalityId), [1, 2])
  assert.deepEqual(rs[1].searched.map((l) => l.cotalityId), [])
})

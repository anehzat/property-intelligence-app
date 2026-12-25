import { test } from "node:test"
import assert from "node:assert/strict"
import {
  addressSearchUrl,
  looksLikeAddress,
  normaliseAddress,
  parseAddressResults,
  searchAddresses,
} from "./address-search.ts"

test("looksLikeAddress needs a leading street number", () => {
  for (const t of ["32 england avenue", "32a King St", "3/32 England Ave", "3-5 Smith St", " 7 Foo Rd"])
    assert.equal(looksLikeAddress(t), true, t)
  for (const t of ["Glebe", "Blacktown near station", "", "32", "Sydney 2000"]) assert.equal(looksLikeAddress(t), false, t)
})

test("normaliseAddress uppercases, expands the street type and drops NSW/postcode", () => {
  assert.equal(normaliseAddress("32 england ave, marrickville NSW 2204"), "32 ENGLAND AVENUE MARRICKVILLE")
  assert.equal(normaliseAddress("32  England   Av"), "32 ENGLAND AVENUE")
  assert.equal(normaliseAddress("10 Glebe Point Rd Glebe"), "10 GLEBE POINT ROAD GLEBE")
  assert.equal(normaliseAddress("5 Stanmore Rd"), "5 STANMORE ROAD")
})

test("normaliseAddress keeps saint names", () => {
  assert.equal(normaliseAddress("32 King St St Peters"), "32 KING STREET ST PETERS")
  assert.equal(normaliseAddress("12 St Johns Rd Glebe"), "12 ST JOHNS ROAD GLEBE")
})

test("normaliseAddress makes input safe for the where clause", () => {
  assert.equal(normaliseAddress("1 O'Connell St"), "1 O''CONNELL STREET")
  assert.equal(normaliseAddress("1 Foo%_; St"), "1 FOO STREET")
  assert.ok(normaliseAddress("1 " + "a".repeat(500)).length <= 100)
})

test("addressSearchUrl", () => {
  const u = new URL(addressSearchUrl("32 england ave"))
  assert.match(u.pathname, /NSW_Geocoded_Addressing_Theme\/FeatureServer\/1\/query$/)
  assert.equal(u.searchParams.get("where"), "address LIKE '32 ENGLAND AVENUE%'")
  assert.equal(u.searchParams.get("outSR"), "4326")
  assert.equal(u.searchParams.get("returnGeometry"), "true")
  assert.equal(u.searchParams.get("resultRecordCount"), "5")
  assert.equal(u.searchParams.get("orderByFields"), "address")
  assert.equal(u.searchParams.get("f"), "json")
})

test("parseAddressResults title-cases and maps x/y to lng/lat", () => {
  const body = {
    features: [{ attributes: { address: "32 ENGLAND AVENUE MARRICKVILLE" }, geometry: { x: 151.1631, y: -33.8999 } }],
  }
  assert.deepEqual(parseAddressResults(body), [{ label: "32 England Avenue Marrickville", lat: -33.8999, lng: 151.1631 }])
  for (const b of [
    { features: [] },
    { features: [{ attributes: {} }] },
    { features: [{ attributes: { address: "X" }, geometry: { x: "a" } }] },
  ])
    assert.deepEqual(parseAddressResults(b), [])
})

test("parseAddressResults returns null for an ArcGIS error or a body without features", () => {
  // ArcGIS reports a failed query as HTTP 200 with an error body.
  for (const b of [null, {}, { error: { code: 400, message: "Unable to complete operation." } }])
    assert.equal(parseAddressResults(b), null)
})

test("searchAddresses returns null when the lookup fails, so it isn't mistaken for no match", async () => {
  assert.equal(await searchAddresses("32 england", async () => new Response("", { status: 500 })), null)
  assert.equal(await searchAddresses("32 england", async () => Response.json({ error: { code: 400 } })), null)
  assert.equal(
    await searchAddresses("32 england", async () => {
      throw new Error("net")
    }),
    null,
  )
  assert.deepEqual(await searchAddresses("32 england", async () => Response.json({ features: [] })), [])
})

test("searchAddresses returns parsed hits", async () => {
  const body = { features: [{ attributes: { address: "32 ENGLAND AVENUE MARRICKVILLE" }, geometry: { x: 151.1, y: -33.9 } }] }
  const hits = await searchAddresses("32 england ave", async () => Response.json(body))
  assert.deepEqual(hits, [{ label: "32 England Avenue Marrickville", lat: -33.9, lng: 151.1 }])
})

test("searchAddresses retries once when the first request hangs", async () => {
  const body = { features: [{ attributes: { address: "32 ENGLAND AVENUE MARRICKVILLE" }, geometry: { x: 151.1, y: -33.9 } }] }
  let calls = 0
  const fetchFn = ((_url: string, init?: RequestInit) => {
    calls++
    if (calls === 1)
      return new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
      )
    return Promise.resolve(Response.json(body))
  }) as typeof fetch
  const hits = await searchAddresses("32 england ave", fetchFn, 20)
  assert.equal(calls, 2)
  assert.deepEqual(hits, [{ label: "32 England Avenue Marrickville", lat: -33.9, lng: 151.1 }])
})

test("searchAddresses gives up after two failed tries", async () => {
  let calls = 0
  const hits = await searchAddresses("32 england ave", async () => {
    calls++
    throw new Error("net")
  })
  assert.equal(calls, 2)
  assert.equal(hits, null)
})

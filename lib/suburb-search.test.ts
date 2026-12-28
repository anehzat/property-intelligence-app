import { test } from "node:test"
import assert from "node:assert/strict"
import {
  normaliseSuburbQuery,
  parseSuburbResults,
  searchSuburbs,
  suburbLabel,
  suburbSearchUrl,
} from "./suburb-search.ts"

test("normalises typed text into an uppercase prefix", () => {
  assert.equal(normaliseSuburbQuery("  dulwich   hill "), "DULWICH HILL")
  assert.equal(normaliseSuburbQuery("Marrickville NSW 2204"), "MARRICKVILLE NSW")
})

test("doubles quotes and drops characters that could break the where clause", () => {
  assert.equal(normaliseSuburbQuery("O'Connell"), "O''CONNELL")
  assert.equal(normaliseSuburbQuery("x%' OR 1=1 --"), "X '' OR --")
  assert.equal(normaliseSuburbQuery("123 %_;"), "")
})

test("caps oversized input at the field length before doubling quotes", () => {
  const q = normaliseSuburbQuery("a".repeat(500))
  assert.equal(q.length, 40)
  const quoted = normaliseSuburbQuery("a".repeat(39) + "'b")
  assert.ok(!quoted.endsWith("'") || quoted.endsWith("''"))
})

test("builds a prefix query on the suburb layer", () => {
  const url = new URL(suburbSearchUrl("glebe"))
  assert.equal(url.searchParams.get("where"), "suburbname LIKE 'GLEBE%'")
  assert.equal(url.searchParams.get("outFields"), "suburbname,postcode")
  assert.equal(url.searchParams.get("f"), "json")
})

test("parses names and postcodes, title-cased and deduplicated", () => {
  const body = {
    features: [
      { attributes: { suburbname: "DULWICH HILL", postcode: 2203 } },
      { attributes: { suburbname: "DULWICH HILL", postcode: 2203 } },
      { attributes: { suburbname: "MOUNT PLEASANT", postcode: 2519 } },
      { attributes: { suburbname: "MOUNT PLEASANT", postcode: 2749 } },
      { attributes: { suburbname: "NOPOST" } },
      { attributes: { suburbname: "  " } },
      { attributes: {} },
      null,
    ],
  }
  assert.deepEqual(parseSuburbResults(body), [
    { name: "Dulwich Hill", postcode: 2203 },
    { name: "Mount Pleasant", postcode: 2519 },
    { name: "Mount Pleasant", postcode: 2749 },
    { name: "Nopost", postcode: null },
  ])
})

test("an ArcGIS error reply is a failed lookup", () => {
  assert.equal(parseSuburbResults({ error: { code: 400 } }), null)
  assert.equal(parseSuburbResults(null), null)
})

test("labels a suburb with its postcode when known", () => {
  assert.equal(suburbLabel({ name: "Glebe", postcode: 2037 }), "Glebe 2037")
  assert.equal(suburbLabel({ name: "Glebe", postcode: null }), "Glebe")
})

test("empty text needs no request", async () => {
  let called = false
  const r = await searchSuburbs("  ", (async () => {
    called = true
    return new Response("{}")
  }) as typeof fetch)
  assert.deepEqual(r, [])
  assert.equal(called, false)
})

test("a failed or hung lookup gives null and never throws", async () => {
  assert.equal(await searchSuburbs("glebe", (async () => new Response("", { status: 500 })) as typeof fetch), null)
  assert.equal(
    await searchSuburbs("glebe", (async () => {
      throw new Error("offline")
    }) as typeof fetch),
    null,
  )
  const hung = ((_u: string, init?: RequestInit) =>
    new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch
  assert.equal(await searchSuburbs("glebe", hung, 10), null)
})

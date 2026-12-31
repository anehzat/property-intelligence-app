import { test } from "node:test"
import assert from "node:assert/strict"
import type { LiveListing } from "../types.ts"
import type { SuburbResult } from "./collect.ts"
import type { Evaluation } from "./evaluate.ts"
import { renderDigest } from "./render.ts"

const listing = (id: number, over: Partial<LiveListing> = {}): LiveListing => ({
  id: `cl-${id}`, cotalityId: id, address: `${id} Test St Marrickville NSW 2204`, suburb: "Marrickville", state: "NSW",
  lat: -33.9, lng: 151.1, type: "house", beds: 3, baths: 1, parking: 1, landSize: 500, priceLabel: "Contact agent",
  price: null, method: null, listedAt: null, agentName: null, agency: null, image: null, market: "on", ...over,
})
const ev = (l: LiveListing, qualifies = true): Evaluation => ({
  unchecked: false,
  listing: l, area: "lmr", frontage: 13.2, checksFailed: false, qualifies, flags: qualifies ? ["Heritage"] : [],
  designs: qualifies
    ? [{ id: "semis-01", name: "Semis 01", variant: "main", bedrooms: "3-4", dwellings: "2", url: "https://www.planning.nsw.gov.au/x" }]
    : [],
  fits: [],
})
const legal = [{ key: "k", title: "Cotality General Disclaimer", paragraphs: ["Data is general in nature."] }]

const a = listing(1, { price: 2_500_000, priceLabel: "$2,500,000" })
const b = listing(2, { price: 1_900_000, priceLabel: "$1,900,000" })
const c = listing(3)
const unknownLand = listing(4, { landSize: null })
const suburbs: SuburbResult[] = [
  { suburb: "Marrickville NSW 2204", total: 59, searched: [a, b, c, unknownLand], error: null },
  { suburb: "Dulwich Hill NSW 2203", total: 0, searched: [], error: "boom" },
]
const base = {
  date: "2026-12-23", suburbs, legal, logoUrl: "https://next.eronka.com/cotality-logo.png", appUrl: "https://next.eronka.com",
  evaluations: [ev(a), ev(b), ev(c), ev(unknownLand, false)], newIds: new Set(["cl-1"]),
}

test("subject counts qualifying and new lots", () => {
  assert.equal(renderDigest(base).subject, "NEXT opportunities · 2026-12-23 · 3 lots (1 new)")
})

test("counts table: for sale, houses and land, land size unknown, qualifying; failed suburb says so", () => {
  const { html, text } = renderDigest(base)
  assert.match(html, /Marrickville NSW 2204<\/td>\s*<td[^>]*>59<\/td>\s*<td[^>]*>4<\/td>\s*<td[^>]*>1<\/td>\s*<td[^>]*>0<\/td>\s*<td[^>]*>3<\/td>/)
  assert.match(html, /Dulwich Hill NSW 2203[\s\S]*could not be searched/)
  assert.match(text, /Marrickville NSW 2204: 59 for sale, 4 houses\/land, 1 land size unknown, 0 not checked, 3 qualify/)
})

test("NEW only on listings first seen today, and NEW lists first then cheapest, unknown price last", () => {
  const { html } = renderDigest(base)
  assert.equal(html.match(/>NEW</g)?.length, 1)
  const order = ["1 Test St", "2 Test St", "3 Test St"].map((s) => html.indexOf(s))
  assert.ok(order.every((i) => i > 0))
  assert.deepEqual([...order].sort((x, y) => x - y), order)
})

test("listing line shows land, frontage, area, 3+ bed design and flags", () => {
  const { html, text } = renderDigest(base)
  assert.match(html, /500 m²/)
  assert.match(html, /13\.2 m frontage/)
  assert.match(html, /LMR/)
  assert.match(html, /Semis 01<\/a> · 3-4 bed · 2 dwellings/)
  assert.match(html, /Heritage/)
  assert.match(text, /Semis 01 · 3-4 bed · 2 dwellings/)
})

test("renders empty day", () => {
  const { html, text, subject } = renderDigest({ ...base, evaluations: [ev(a, false)], newIds: new Set() })
  assert.match(html, /No qualifying listings today/)
  assert.match(html, /Marrickville NSW 2204/)
  assert.match(text, /No qualifying listings today/)
  assert.equal(subject, "NEXT opportunities · 2026-12-23 · 0 lots (0 new)")
})

test("escapes html in listing fields", () => {
  const evil = listing(9, { address: `9 A & B <St> "x"`, priceLabel: "<b>$1</b>" })
  const { html } = renderDigest({ ...base, suburbs: [{ ...suburbs[0], searched: [evil] }], evaluations: [ev(evil)] })
  assert.ok(html.includes("9 A &amp; B &lt;St&gt; &quot;x&quot;"))
  assert.ok(html.includes("&lt;b&gt;$1&lt;/b&gt;"))
  assert.ok(!html.includes("<St>"))
})

test("text part lists every qualifying address and the legal footer is present with the logo", () => {
  const { html, text } = renderDigest(base)
  for (const l of [a, b, c]) assert.ok(text.includes(l.address))
  assert.ok(!text.includes(unknownLand.address))
  assert.match(html, /Cotality General Disclaimer/)
  assert.match(html, /<img[^>]+src="https:\/\/next\.eronka\.com\/cotality-logo\.png"/)
  assert.match(text, /Data is general in nature\./)
})

test("html declares utf-8, so · and m² survive clients that ignore the MIME charset", () => {
  assert.match(renderDigest(base).html, /^<!doctype html><html><head><meta charset="utf-8">/)
})

test("lots the NSW checks could not reach are counted and listed, not dropped", () => {
  const u = listing(7, { address: "7 Outage St Marrickville NSW 2204" })
  const unchecked: Evaluation = { ...ev(u, false), unchecked: true, checksFailed: true, flags: ["Zoning not checked"] }
  const s = [{ ...suburbs[0], searched: [a, u] }]
  const { html, text } = renderDigest({ ...base, suburbs: s, evaluations: [ev(a), unchecked] })
  assert.match(html, /Not checked<\/th>/)
  assert.match(html, /Marrickville NSW 2204<\/td>\s*<td[^>]*>59<\/td>\s*<td[^>]*>2<\/td>\s*<td[^>]*>0<\/td>\s*<td[^>]*>1<\/td>\s*<td[^>]*>1<\/td>/)
  assert.match(html, /Could not be checked today[\s\S]*7 Outage St[\s\S]*Zoning not checked/)
  assert.match(text, /1 not checked/)
  assert.match(text, /Could not be checked today[\s\S]*7 Outage St/)
})

test("each address links to its listing on the NEXT site, not left for Gmail to turn into a search link", () => {
  const { html, text } = renderDigest(base)
  const link = "https://next.eronka.com/?listing=cl-1&amp;suburb=Marrickville%20NSW%202204"
  assert.ok(html.includes(`<a href="${link}"`), html)
  assert.match(text, /https:\/\/next\.eronka\.com\/\?listing=cl-1&suburb=Marrickville%20NSW%202204/)
})

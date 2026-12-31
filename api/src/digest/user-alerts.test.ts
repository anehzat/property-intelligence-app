import { test } from "node:test"
import assert from "node:assert/strict"
import type { PrefsRecord } from "../alerts-store.ts"
import { isSydneyMonday, renderUserEmail, suburbQuery, sydneyDate, unionSuburbs } from "./user-alerts.ts"

const rec = (suburbs: { name: string; postcode: number | null }[], over: Partial<PrefsRecord> = {}): PrefsRecord => ({
  userId: "u", email: "a@b.c", name: null, updatedAt: 0,
  prefs: { designIds: [], alerts: [{ id: "a", criteria: { suburbs, minFrontage: 0, minLandSize: 0 }, frequency: "Daily digest", active: true }] },
  ...over,
})

test("suburbs read as Cotality queries", () => {
  assert.equal(suburbQuery({ name: "Dulwich Hill", postcode: 2203 }), "Dulwich Hill NSW 2203")
  assert.equal(suburbQuery({ name: "Glebe", postcode: null }), "Glebe NSW")
})

test("the union lists each suburb once, skipping users without an email", () => {
  const out = unionSuburbs(
    [rec([{ name: "Marrickville", postcode: 2204 }, { name: "Glebe", postcode: 2037 }]), rec([{ name: "marrickville", postcode: 2204 }]), rec([{ name: "Unverified", postcode: 1 }], { email: null })],
    false,
  )
  assert.deepEqual(out, ["Marrickville NSW 2204", "Glebe NSW 2037"])
})

test("sydneyDate uses Sydney's calendar day, not UTC", () => {
  assert.equal(sydneyDate(new Date("2026-12-22T21:30:00Z")), "2026-12-23")
  assert.equal(sydneyDate(new Date("2026-06-30T13:59:00Z")), "2026-06-30")
  assert.equal(sydneyDate(new Date("2026-06-30T14:01:00Z")), "2026-07-01")
})

test("Monday is judged in Sydney", () => {
  assert.equal(isSydneyMonday(new Date("2026-12-27T21:00:00Z")), true) // Mon 08:00 AEDT
  assert.equal(isSydneyMonday(new Date("2026-12-28T14:00:00Z")), false) // Tue 01:00 AEDT
})

test("addresses and names are escaped in the HTML", () => {
  const e = {
    listing: { id: "x", address: `<script>1</script> St`, price: null, priceLabel: null, landSize: 500, beds: null },
    area: "lmr", frontage: 13, flags: [], fits: [], designs: [],
  }
  const email = renderUserEmail({
    rec: rec([{ name: "Glebe", postcode: 2037 }]),
    date: "2026-12-28",
    matches: [{ evaluation: e as never, designs: [{ id: "semis-01", name: "Semis 01", variant: "main", bedrooms: "3-4", dwellings: "2", url: "https://x/" }], suburb: "Glebe", query: "Glebe NSW 2037", alertIds: ["a"] }],
    total: 60,
    alerts: rec([{ name: "Glebe", postcode: 2037 }]).prefs.alerts,
    legal: [],
    logoUrl: "https://next.eronka.com/cotality-logo.png",
    appUrl: "https://next.eronka.com/",
  })
  assert.doesNotMatch(email.html, /<script>/)
  assert.match(email.html, /&lt;script&gt;/)
  assert.match(email.text, /Showing 1 of 60/)
  assert.match(email.subject, /60 new sites for a Pattern Book design/)
  assert.match(email.text, /https:\/\/next\.eronka\.com\/alerts\//)
})

test("each address links to its listing on the NEXT site with the suburb query that found it", () => {
  const e = {
    listing: { id: "cl-42", address: "1 Test St Glebe", price: null, priceLabel: null, landSize: 500, beds: null },
    area: "lmr", frontage: 13, flags: [], fits: [], designs: [],
  }
  const email = renderUserEmail({
    rec: rec([{ name: "Glebe", postcode: 2037 }]),
    date: "2026-12-28",
    matches: [{ evaluation: e as never, designs: [], suburb: "Glebe", query: "Glebe NSW 2037", alertIds: ["a"] }],
    total: 1,
    alerts: rec([{ name: "Glebe", postcode: 2037 }]).prefs.alerts,
    legal: [],
    logoUrl: "https://next.eronka.com/cotality-logo.png",
    appUrl: "https://next.eronka.com/",
  })
  assert.ok(email.html.includes('<a href="https://next.eronka.com/?listing=cl-42&amp;suburb=Glebe%20NSW%202037"'))
  assert.match(email.text, /\n {2}https:\/\/next\.eronka\.com\/\?listing=cl-42&suburb=Glebe%20NSW%202037\n/)
})

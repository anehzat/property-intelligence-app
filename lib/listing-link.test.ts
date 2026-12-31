import { test } from "node:test"
import assert from "node:assert/strict"
import { findListingPage, listingLinkUrl, parseListingLink } from "./listing-link.ts"

test("listingLinkUrl links to Discover with the listing and its suburb", () => {
  assert.equal(
    listingLinkUrl("https://next.eronka.com/", { id: "cl-123", suburb: "Marrickville NSW 2204" }),
    "https://next.eronka.com/?listing=cl-123&suburb=Marrickville%20NSW%202204",
  )
})

test("parseListingLink reads back what listingLinkUrl writes", () => {
  const url = new URL(listingLinkUrl("https://next.eronka.com", { id: "cl-9", suburb: "St Peters NSW 2044" }))
  assert.deepEqual(parseListingLink(url.search), { id: "cl-9", suburb: "St Peters NSW 2044" })
  assert.deepEqual(parseListingLink("?listing=cl-9&suburb=Glebe+NSW"), { id: "cl-9", suburb: "Glebe NSW" })
})

test("parseListingLink ignores missing, odd or oversized values", () => {
  assert.equal(parseListingLink(""), null)
  assert.equal(parseListingLink("?listing=cl-1"), null)
  assert.equal(parseListingLink("?suburb=Glebe"), null)
  assert.equal(parseListingLink("?listing=123&suburb=Glebe"), null)
  assert.equal(parseListingLink("?listing=cl-1&suburb=%20%20"), null)
  assert.equal(parseListingLink(`?listing=cl-1&suburb=${"a".repeat(101)}`), null)
  assert.equal(parseListingLink(`?listing=cl-${"1".repeat(30)}&suburb=Glebe`), null)
  assert.equal(parseListingLink("?listing=cl-1%3Cx%3E&suburb=Glebe"), null)
})

test("findListingPage walks pages until the listing turns up", async () => {
  const pages = [["cl-1", "cl-2"], ["cl-3"], ["cl-4"]]
  const asked: number[] = []
  const found = await findListingPage("cl-3", async (p) => {
    asked.push(p)
    return { listings: pages[p].map((id) => ({ id })), totalPages: pages.length }
  })
  assert.deepEqual(found, { page: 1, listing: { id: "cl-3" } })
  assert.deepEqual(asked, [0, 1])
})

test("findListingPage gives null when the listing is gone, stopping at the last page", async () => {
  const asked: number[] = []
  const found = await findListingPage("cl-9", async (p) => {
    asked.push(p)
    return { listings: [{ id: `cl-${p}` }], totalPages: 2 }
  })
  assert.equal(found, null)
  assert.deepEqual(asked, [0, 1])
})

test("findListingPage stops after maxPages even if Cotality reports more", async () => {
  let calls = 0
  const found = await findListingPage(
    "cl-x",
    async () => {
      calls++
      return { listings: [], totalPages: 500 }
    },
    3,
  )
  assert.equal(found, null)
  assert.equal(calls, 3)
})

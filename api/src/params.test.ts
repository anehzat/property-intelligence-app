import { test } from "node:test"
import assert from "node:assert/strict"
import { BadRequest, parseConnectBody, parseListingsQuery, parsePropertyId } from "./params.ts"

test("parseListingsQuery accepts any suburb name and tidies its spacing", () => {
  assert.deepEqual(parseListingsQuery({ suburb: "  glebe   nsw " }), {
    suburb: "glebe nsw", types: [], minLandArea: 0, page: 0, market: "on",
  })
})

test("parseListingsQuery parses types, land area and page", () => {
  assert.deepEqual(
    parseListingsQuery({ suburb: "Blacktown", types: "house, land", minLandArea: "500", page: "3" }),
    { suburb: "Blacktown", types: ["HOUSE", "LAND"], minLandArea: 500, page: 3, market: "on" },
  )
})

test("parseListingsQuery accepts suburbs with postcodes, apostrophes and hyphens", () => {
  for (const suburb of ["Glebe 2037", "O'Connor ACT", "Kings Langley", "Bonnet Bay-Como", "St. Ives"]) {
    assert.equal(parseListingsQuery({ suburb }).suburb, suburb)
  }
})

test("parseListingsQuery rejects missing, too short, too long or odd suburbs", () => {
  for (const suburb of [undefined, "", " ", "G", "x".repeat(61), "../Blacktown", "Glebe&page=1", "<script>"]) {
    assert.throws(() => parseListingsQuery({ suburb }), BadRequest, String(suburb))
  }
})

test("parseListingsQuery rejects bad types, land area and page", () => {
  assert.throws(() => parseListingsQuery({ suburb: "Blacktown", types: "CASTLE" }), BadRequest)
  assert.throws(() => parseListingsQuery({ suburb: "Blacktown", minLandArea: "-5" }), BadRequest)
  assert.throws(() => parseListingsQuery({ suburb: "Blacktown", minLandArea: "1e9" }), BadRequest)
  assert.throws(() => parseListingsQuery({ suburb: "Blacktown", page: "1.5" }), BadRequest)
  assert.throws(() => parseListingsQuery({ suburb: "Blacktown", page: "501" }), BadRequest)
})

test("parsePropertyId accepts digits only", () => {
  assert.equal(parsePropertyId("47872329"), 47872329)
  for (const v of [undefined, "", "abc", "12/../3", "1".repeat(13)]) {
    assert.throws(() => parsePropertyId(v), BadRequest, String(v))
  }
})

const origins = ["https://next.eronka.com"]
const cb = (o: object) => JSON.stringify(o)

test("parseConnectBody accepts an allowlisted redirect URI", () => {
  assert.deepEqual(
    parseConnectBody(cb({ code: "c1", redirectUri: "https://next.eronka.com/auth/rpdata/callback/" }), origins),
    { code: "c1", redirectUri: "https://next.eronka.com/auth/rpdata/callback/" },
  )
  const b64 = Buffer.from(cb({ code: "c1", redirectUri: "https://next.eronka.com/auth/rpdata/callback/" })).toString("base64")
  assert.equal(parseConnectBody(b64, origins, true).code, "c1")
})

test("parseConnectBody rejects another origin, a path without the trailing slash, a missing code, and non-JSON", () => {
  const bad = [
    cb({ code: "c1", redirectUri: "https://evil.test/auth/rpdata/callback/" }),
    cb({ code: "c1", redirectUri: "https://next.eronka.com/auth/rpdata/callback" }),
    cb({ redirectUri: "https://next.eronka.com/auth/rpdata/callback/" }),
    "not json",
    undefined,
  ]
  for (const b of bad) assert.throws(() => parseConnectBody(b, origins), BadRequest)
})

test("parseListingsQuery reads market, defaulting to on", () => {
  assert.equal(parseListingsQuery({ suburb: "Glebe" }).market, "on")
  assert.equal(parseListingsQuery({ suburb: "Glebe", market: "" }).market, "on")
  assert.equal(parseListingsQuery({ suburb: "Glebe", market: "on" }).market, "on")
  assert.equal(parseListingsQuery({ suburb: "Glebe", market: "off" }).market, "off")
  for (const market of ["sold", "OFF", "1"]) {
    assert.throws(() => parseListingsQuery({ suburb: "Glebe", market }), /market must be on or off/, market)
  }
})

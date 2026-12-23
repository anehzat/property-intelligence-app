import { test } from "node:test"
import assert from "node:assert/strict"
import { parseSuburbAt, suburbAt, suburbAtUrl, titleCaseSuburb } from "./suburb-at.ts"
import { liveSuburbQuery } from "./live.ts"

test("suburbAtUrl queries the point as lng,lat in WGS84", () => {
  const u = new URL(suburbAtUrl(-33.879, 151.185))
  assert.match(u.pathname, /NSW_Administrative_Boundaries_Theme\/FeatureServer\/2\/query$/)
  assert.equal(u.searchParams.get("geometry"), "151.185,-33.879")
  assert.equal(u.searchParams.get("geometryType"), "esriGeometryPoint")
  assert.equal(u.searchParams.get("inSR"), "4326")
  assert.equal(u.searchParams.get("outFields"), "suburbname")
  assert.equal(u.searchParams.get("returnGeometry"), "false")
  assert.equal(u.searchParams.get("f"), "json")
})

test("titleCaseSuburb", () => {
  assert.equal(titleCaseSuburb("GLEBE"), "Glebe")
  assert.equal(titleCaseSuburb("DULWICH HILL"), "Dulwich Hill")
  assert.equal(titleCaseSuburb("O'CONNELL"), "O'Connell")
  assert.equal(liveSuburbQuery(titleCaseSuburb("O'CONNELL")), "O'Connell")
})

test("parseSuburbAt", () => {
  assert.equal(parseSuburbAt({ features: [{ attributes: { suburbname: "GLEBE" } }] }), "Glebe NSW")
  assert.equal(parseSuburbAt({ features: [] }), null)
  assert.equal(parseSuburbAt({ features: [{ attributes: { suburbname: "  " } }] }), null)
  assert.equal(parseSuburbAt({ error: { code: 400 } }), null)
  assert.equal(parseSuburbAt(null), null)
})

test("suburbAt returns null on HTTP error, network error and timeout", async () => {
  assert.equal(await suburbAt(0, 0, async () => new Response("", { status: 500 })), null)
  assert.equal(
    await suburbAt(0, 0, async () => {
      throw new TypeError("offline")
    }),
    null,
  )
  const hang: typeof fetch = (_u, init) =>
    new Promise((_r, rej) => init?.signal?.addEventListener("abort", () => rej(new Error("aborted"))))
  assert.equal(await suburbAt(0, 0, hang, 20), null)
})

test("suburbAt returns the suburb", async () => {
  const ok: typeof fetch = async () => Response.json({ features: [{ attributes: { suburbname: "GLEBE" } }] })
  assert.equal(await suburbAt(-33.879, 151.185, ok), "Glebe NSW")
})

test("parseSuburbAt adds NSW so Cotality doesn't pick a same-named suburb in another state", () => {
  // Cawdor near Camden came back as Cawdor QLD without the state.
  const q = parseSuburbAt({ features: [{ attributes: { suburbname: "CAWDOR" } }] })
  assert.equal(q, "Cawdor NSW")
  assert.equal(liveSuburbQuery(q!), "Cawdor NSW")
})

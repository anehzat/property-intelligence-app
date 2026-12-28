import { test } from "node:test"
import assert from "node:assert/strict"
import { route, type RouteDeps } from "./routes.ts"
import type { CotalityClient } from "./cotality.ts"
import type { TokenManager } from "./rpdata-tokens.ts"
import { createMemoryPrefsStore } from "./alerts-store.ts"

const silent = () => {}
const deps = (over: Partial<RouteDeps> = {}): RouteDeps => ({
  client: {} as CotalityClient,
  tokens: {} as TokenManager,
  dataAuth: "client",
  redirectOrigins: [],
  silent: null,
  legal: async () => [],
  now: () => new Date(1_700_000_000_000),
  ...over,
})
const claims = (extra: Record<string, unknown> = {}) => ({
  authorizer: { jwt: { claims: { sub: "user-1", email: "Builder@Example.com", email_verified: "true", name: "Pat", ...extra } } },
})
const alert = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  criteria: { suburbs: [{ name: "Marrickville", postcode: 2204 }], minFrontage: 0, minLandSize: 0 },
  frequency: "Daily digest",
  active: true,
  ...extra,
})
const put = (body: unknown, extra = {}) => ({ routeKey: "PUT /alerts", body: JSON.stringify(body), requestContext: claims(extra) })

test("alerts need a signed-in user", async () => {
  const r = await route({ routeKey: "GET /alerts" }, deps({ prefs: createMemoryPrefsStore() }), silent)
  assert.equal(r.statusCode, 401)
})

test("alerts answer 503 when the table isn't configured", async () => {
  const r = await route({ routeKey: "GET /alerts", requestContext: claims() }, deps(), silent)
  assert.equal(r.statusCode, 503)
})

test("GET gives empty settings for a new user", async () => {
  const r = await route({ routeKey: "GET /alerts", requestContext: claims() }, deps({ prefs: createMemoryPrefsStore() }), silent)
  assert.equal(r.statusCode, 200)
  assert.deepEqual(JSON.parse(r.body), { designIds: [], alerts: [] })
})

test("PUT saves normalised settings with the verified email and name", async () => {
  const prefs = createMemoryPrefsStore()
  const r = await route(put({ designIds: ["terraces-01", "nope"], alerts: [alert("a1")] }), deps({ prefs }), silent)
  assert.equal(r.statusCode, 200)
  assert.deepEqual(JSON.parse(r.body).designIds, ["terraces-01"])
  const rec = await prefs.get("user-1")
  assert.equal(rec?.email, "builder@example.com")
  assert.equal(rec?.name, "Pat")
  assert.equal(rec?.updatedAt, 1_700_000_000_000)
  assert.equal(rec?.prefs.alerts[0].id, "a1")
})

test("an unverified email is not stored, so the digest won't send to it", async () => {
  const prefs = createMemoryPrefsStore()
  await route(put({ alerts: [alert("a1")] }, { email_verified: "false" }), deps({ prefs }), silent)
  assert.equal((await prefs.get("user-1"))?.email, null)
})

test("PUT keeps lastSentOn from the stored copy and ignores the client's", async () => {
  const prefs = createMemoryPrefsStore()
  await prefs.put({
    userId: "user-1", email: "builder@example.com", name: null, updatedAt: 1,
    prefs: { designIds: [], alerts: [{ ...alert("a1"), frequency: "Daily digest", lastSentOn: "2026-12-20" } as never] },
  })
  const r = await route(put({ alerts: [alert("a1", { lastSentOn: "2099-01-01" })] }), deps({ prefs }), silent)
  assert.equal(JSON.parse(r.body).alerts[0].lastSentOn, "2026-12-20")
})

test("PUT refuses bad bodies with 400 and stores nothing", async () => {
  const prefs = createMemoryPrefsStore()
  const eleven = Array.from({ length: 11 }, (_, i) => ({ name: `S${i}`, postcode: 2000 + i }))
  const cases = [
    { routeKey: "PUT /alerts", body: "not json", requestContext: claims() },
    put({ alerts: "x" }),
    put({ alerts: [alert("a", { criteria: { suburbs: eleven.slice(0, 6), minFrontage: 0, minLandSize: 0 } }), alert("b", { criteria: { suburbs: eleven.slice(6), minFrontage: 0, minLandSize: 0 } })] }),
    { routeKey: "PUT /alerts", body: JSON.stringify({ alerts: [], pad: "x".repeat(70_000) }), requestContext: claims() },
  ]
  for (const c of cases) {
    const r = await route(c, deps({ prefs }), silent)
    assert.equal(r.statusCode, 400, c.body?.slice(0, 40))
  }
  assert.equal(await prefs.get("user-1"), null)
})

test("PUT reads a base64 body", async () => {
  const prefs = createMemoryPrefsStore()
  const r = await route(
    { routeKey: "PUT /alerts", isBase64Encoded: true, body: Buffer.from(JSON.stringify({ alerts: [alert("a1")] })).toString("base64"), requestContext: claims() },
    deps({ prefs }),
    silent,
  )
  assert.equal(r.statusCode, 200)
})

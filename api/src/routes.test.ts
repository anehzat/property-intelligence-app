import { test } from "node:test"
import assert from "node:assert/strict"
import { route, type RouteDeps } from "./routes.ts"
import { CotalityError, type CotalityClient } from "./cotality.ts"
import { RpDataError, type TokenManager } from "./rpdata-tokens.ts"

const summary = {
  propertySummary: { id: 5, propertyType: "HOUSE", coordinate: { latitude: -33.7, longitude: 150.9 } },
}

function client(over: Partial<CotalityClient> = {}): CotalityClient & { queries: string[] } {
  const queries: string[] = []
  return {
    queries,
    async suggestLocality(q) { queries.push(q); return { localityId: 777, name: "Seven Hills NSW 2147" } },
    async searchForSale() {
      return { _embedded: { propertySummaryList: [summary] }, page: { totalElements: 1, totalPages: 1 } }
    },
    async saleCampaign() {
      return { forSalePropertyCampaign: { campaigns: [{ isActiveCampaign: true, agent: { agent: "A" } }] } }
    },
    async searchAll() {
      return { _embedded: { propertySummaryList: [summary, { propertySummary: { ...summary.propertySummary, id: 6 } }] }, page: { totalElements: 50, totalPages: 3 } }
    },
    async salesHistory() {
      return { saleList: [{ contractDate: "2012-09-08", price: 1442000, agencyName: "McGrath" }] }
    },
    async legalContent() { return null },
    ...over,
  }
}
const silent = () => {}

function tokens(over: Partial<TokenManager> = {}): TokenManager & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    async status(id) { calls.push(`status:${id}`); return { connected: true, username: "u@x.com" } },
    async connect(id, code, uri) { calls.push(`connect:${id}:${code}:${uri}`); return { connected: true, username: "u@x.com" } },
    async disconnect(id) { calls.push(`disconnect:${id}`) },
    async accessToken(id) { calls.push(`token:${id}`); return "user-token" },
    ...over,
  }
}
const deps = (client: CotalityClient, over: Partial<RouteDeps> = {}): RouteDeps => ({
  client,
  tokens: tokens(),
  dataAuth: "client",
  redirectOrigins: ["https://next.eronka.com"],
  silent: null,
  legal: async () => [{ key: "clData_anz", title: "Cotality General Disclaimer", paragraphs: ["p1"] }],
  ...over,
})
const silentCreds = { apiKey: "key", secret: "s", rppBaseUrl: "https://rpp.test/rpp" }
const authed = (sub = "user-1") => ({ authorizer: { jwt: { claims: { sub } } } })
const body = (r: { body: string }) => JSON.parse(r.body)

test("GET /listings returns mapped listings", async () => {
  const c = client()
  const r = await route({ routeKey: "GET /listings", queryStringParameters: { suburb: "Seven Hills" } }, deps(c), silent)
  assert.equal(r.statusCode, 200)
  assert.equal(r.headers["content-type"], "application/json")
  assert.deepEqual(c.queries, ["Seven Hills"])
  assert.equal(body(r).listings[0].id, "cl-5")
  assert.equal(body(r).listings[0].state, "NSW")
  assert.equal(body(r).suburb, "Seven Hills")
  assert.equal(body(r).state, "NSW")
})

test("GET /listings sends any suburb to Cotality and answers with Cotality's locality name", async () => {
  const c = client({ async suggestLocality(q) { c.queries.push(q); return { localityId: 9, name: "Glebe NSW 2037" } } })
  const r = await route({ routeKey: "GET /listings", queryStringParameters: { suburb: "glebe" } }, deps(c), silent)
  assert.equal(r.statusCode, 200)
  assert.deepEqual(c.queries, ["glebe"])
  assert.equal(body(r).suburb, "Glebe")
  assert.equal(body(r).listings[0].suburb, "Glebe")
})

test("GET /listings is 404 when Cotality knows no such suburb", async () => {
  const c = client({ async suggestLocality() { throw new CotalityError(404, "Locality not found") } })
  const r = await route({ routeKey: "GET /listings", queryStringParameters: { suburb: "Xyzzy" } }, deps(c), silent)
  assert.equal(r.statusCode, 404)
  assert.equal(body(r).error, 'Cotality has no suburb matching "Xyzzy"')
})

test("GET /listings with a malformed suburb is 400 and never calls Cotality", async () => {
  const c = client()
  const r = await route({ routeKey: "GET /listings", queryStringParameters: { suburb: "<x>" } }, deps(c), silent)
  assert.equal(r.statusCode, 400)
  assert.deepEqual(c.queries, [])
})

test("GET /listings/{id}/campaign returns the campaign or 404", async () => {
  const ok = await route({ routeKey: "GET /listings/{id}/campaign", pathParameters: { id: "5" } }, deps(client()), silent)
  assert.equal(ok.statusCode, 200)
  assert.equal(body(ok).agentName, "A")
  const none = await route(
    { routeKey: "GET /listings/{id}/campaign", pathParameters: { id: "5" } },
    deps(client({ async saleCampaign() { return null } })),
    silent,
  )
  assert.equal(none.statusCode, 404)
})

test("Cotality errors map to 502/503", async () => {
  const cases: [unknown, number, RegExp][] = [
    [new CotalityError(401, "x"), 502, /authentication failed/],
    [new CotalityError(429, "x"), 503, /quota exceeded/],
    [new CotalityError(500, "x"), 502, /unavailable/],
    [new TypeError("fetch failed"), 502, /unavailable/],
  ]
  for (const [err, status, msg] of cases) {
    const r = await route(
      { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown" } },
      deps(client({ async suggestLocality() { throw err } })),
      silent,
    )
    assert.equal(r.statusCode, status)
    assert.match(body(r).error, msg)
  }
})

test("unknown routes are 404", async () => {
  const r = await route({ routeKey: "GET /nope" }, deps(client()), silent)
  assert.equal(r.statusCode, 404)
})

test("logs one line with route, status and duration but no listing data", async () => {
  const lines: string[] = []
  await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown" }, requestContext: { requestId: "r1" } },
    deps(client()),
    (l) => lines.push(l),
  )
  assert.equal(lines.length, 1)
  const entry = JSON.parse(lines[0])
  assert.equal(entry.requestId, "r1")
  assert.equal(entry.route, "GET /listings")
  assert.equal(entry.status, 200)
  assert.equal(typeof entry.ms, "number")
  assert.ok(!lines[0].includes("cl-5"))
})

const connectBody = JSON.stringify({ code: "abc", redirectUri: "https://next.eronka.com/auth/rpdata/callback/" })

test("GET /rpdata/status returns the manager's status for claims.sub", async () => {
  const tk = tokens()
  const r = await route({ routeKey: "GET /rpdata/status", requestContext: authed("u9") }, deps(client(), { tokens: tk }), silent)
  assert.equal(r.statusCode, 200)
  assert.deepEqual(body(r), { connected: true, username: "u@x.com", silentLogin: false, canSkip: false })
  assert.deepEqual(tk.calls, ["status:u9"])
  const on = await route(
    { routeKey: "GET /rpdata/status", requestContext: authed("u9") },
    deps(client(), { silent: silentCreds }),
    silent,
  )
  assert.equal(body(on).silentLogin, true)
})

test("POST /rpdata/connect returns 200 {connected, username}", async () => {
  const tk = tokens()
  const r = await route(
    { routeKey: "POST /rpdata/connect", body: connectBody, requestContext: authed("u9") },
    deps(client(), { tokens: tk }),
    silent,
  )
  assert.equal(r.statusCode, 200)
  assert.deepEqual(body(r), { connected: true, username: "u@x.com" })
  assert.deepEqual(tk.calls, ["connect:u9:abc:https://next.eronka.com/auth/rpdata/callback/"])
})

test("POST /rpdata/connect with a bad body is 400", async () => {
  const tk = tokens()
  for (const b of ["nope", JSON.stringify({ code: "abc", redirectUri: "https://evil.test/auth/rpdata/callback/" })]) {
    const r = await route(
      { routeKey: "POST /rpdata/connect", body: b, requestContext: authed() },
      deps(client(), { tokens: tk }),
      silent,
    )
    assert.equal(r.statusCode, 400)
  }
  assert.deepEqual(tk.calls, [])
})

test("RpDataError maps to its status and {error, code}", async () => {
  const tk = tokens({ async status() { throw new RpDataError(409, "RPDATA_IN_USE", "In use") } })
  const lines: string[] = []
  const r = await route(
    { routeKey: "GET /rpdata/status", requestContext: authed() },
    deps(client(), { tokens: tk }),
    (l) => lines.push(l),
  )
  assert.equal(r.statusCode, 409)
  assert.deepEqual(body(r), { error: "In use", code: "RPDATA_IN_USE" })
  assert.equal(JSON.parse(lines[0]).code, "RPDATA_IN_USE")
})

test("DELETE /rpdata/connection returns 204", async () => {
  const tk = tokens()
  const r = await route(
    { routeKey: "DELETE /rpdata/connection", requestContext: authed("u9") },
    deps(client(), { tokens: tk }),
    silent,
  )
  assert.equal(r.statusCode, 204)
  assert.equal(r.body, "")
  assert.deepEqual(tk.calls, ["disconnect:u9"])
})

test("a missing claims.sub is 401", async () => {
  const tk = tokens()
  for (const routeKey of ["GET /rpdata/status", "POST /rpdata/connect", "DELETE /rpdata/connection", "GET /rpdata/silent-login"]) {
    const r = await route({ routeKey, body: connectBody }, deps(client(), { tokens: tk }), silent)
    assert.equal(r.statusCode, 401)
    assert.deepEqual(body(r), { error: "Unauthorized" })
  }
  assert.deepEqual(tk.calls, [])
})

test("user mode passes the user's token to Cotality", async () => {
  const seen: (string | undefined)[] = []
  const c = client({
    async suggestLocality(_q, t) { seen.push(t); return { localityId: 1, name: "Blacktown NSW 2148" } },
    async searchForSale(_l, _q, t) { seen.push(t); return {} },
  })
  const r = await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown" }, requestContext: authed("u9") },
    deps(c, { dataAuth: "user" }),
    silent,
  )
  assert.equal(r.statusCode, 200)
  assert.deepEqual(seen, ["user-token", "user-token"])
})

test("user mode without a link is 409 RPDATA_NOT_LINKED", async () => {
  const tk = tokens({ async accessToken() { throw new RpDataError(409, "RPDATA_NOT_LINKED", "RP Data not linked") } })
  const r = await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown" }, requestContext: authed() },
    deps(client(), { tokens: tk, dataAuth: "user" }),
    silent,
  )
  assert.equal(r.statusCode, 409)
  assert.deepEqual(body(r), { error: "RP Data not linked", code: "RPDATA_NOT_LINKED" })
})

const staff = (email = "trong@eronka.com", verified: unknown = "true") => ({
  authorizer: { jwt: { claims: { sub: "user-1", email, email_verified: verified } } },
})

test("user mode ignores ?auth=client for anyone not on the skip list", async () => {
  for (const ctx of [authed(), staff("someone@else.com"), staff("trong@eronka.com", "false")]) {
    const tk = tokens()
    const r = await route(
      { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown", auth: "client" }, requestContext: ctx },
      deps(client(), { tokens: tk, dataAuth: "user", skipEmails: ["trong@eronka.com"] }),
      silent,
    )
    assert.equal(r.statusCode, 200)
    assert.deepEqual(tk.calls, ["token:user-1"])
  }
})

test("GET /rpdata/status reports canSkip for a listed, verified email", async () => {
  const d = deps(client(), { skipEmails: ["trong@eronka.com"] })
  const yes = await route({ routeKey: "GET /rpdata/status", requestContext: staff("Trong@Eronka.com") }, d, silent)
  assert.equal(body(yes).canSkip, true)
  const no = await route({ routeKey: "GET /rpdata/status", requestContext: staff("x@y.com") }, d, silent)
  assert.equal(body(no).canSkip, false)
})

test("a listed user with ?auth=client uses the client credentials", async () => {
  const tk = tokens()
  const seen: (string | undefined)[] = []
  const c = client({
    async suggestLocality(_q, t) { seen.push(t); return { localityId: 1, name: "Blacktown NSW 2148" } },
    async searchForSale(_l, _q, t) { seen.push(t); return {} },
    async saleCampaign(_id, t) { seen.push(t); return {} },
  })
  const d = deps(c, { tokens: tk, dataAuth: "user", skipEmails: ["trong@eronka.com"] })
  const listings = await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown", auth: "client" }, requestContext: staff() },
    d,
    silent,
  )
  assert.equal(listings.statusCode, 200)
  await route(
    { routeKey: "GET /listings/{id}/campaign", pathParameters: { id: "5" }, queryStringParameters: { auth: "client" }, requestContext: staff() },
    d,
    silent,
  )
  assert.deepEqual(seen, [undefined, undefined, undefined])
  assert.deepEqual(tk.calls, [])
})

test('user mode 401 from Cotality is 502 "Cotality rejected the RP Data token"', async () => {
  const r = await route(
    { routeKey: "GET /listings/{id}/campaign", pathParameters: { id: "5" }, requestContext: authed() },
    deps(client({ async saleCampaign() { throw new CotalityError(401, "user token rejected", true) } }), { dataAuth: "user" }),
    silent,
  )
  assert.equal(r.statusCode, 502)
  assert.deepEqual(body(r), { error: "Cotality rejected the RP Data token" })
})

test("client mode never calls tokens.accessToken", async () => {
  const tk = tokens()
  const seen: (string | undefined)[] = []
  const c = client({ async suggestLocality(_q, t) { seen.push(t); return { localityId: 1, name: "Blacktown NSW 2148" } } })
  await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown" }, requestContext: authed() },
    deps(c, { tokens: tk }),
    silent,
  )
  assert.deepEqual(tk.calls, [])
  assert.deepEqual(seen, [undefined])
})

test("GET /rpdata/silent-login signs a dashboard URL with the user's token, uncached", async () => {
  const tk = tokens()
  const r = await route(
    { routeKey: "GET /rpdata/silent-login", requestContext: authed("u9") },
    deps(client(), { tokens: tk, silent: silentCreds, now: () => new Date("2026-11-02T00:00:00Z") }),
    silent,
  )
  assert.equal(r.statusCode, 200)
  assert.equal(r.headers["cache-control"], "no-store")
  const url = new URL(body(r).url)
  assert.equal(url.origin + url.pathname, "https://rpp.test/rpp/dashboard.html")
  assert.equal(url.searchParams.get("oauthToken"), "user-token")
  assert.equal(url.searchParams.get("apiKey"), "key")
  assert.match(url.searchParams.get("hash") ?? "", /^[0-9a-f]{64}$/)
  assert.deepEqual(tk.calls, ["token:u9"])
})

test("GET /rpdata/silent-login opens a property page", async () => {
  const r = await route(
    { routeKey: "GET /rpdata/silent-login", queryStringParameters: { page: "property", propertyId: "123" }, requestContext: authed() },
    deps(client(), { silent: silentCreds }),
    silent,
  )
  const url = new URL(body(r).url)
  assert.equal(url.pathname, "/rpp/property/detail.html")
  assert.equal(url.searchParams.get("propertyId"), "123")
})

test("GET /rpdata/silent-login is 503 until configured and 400 for a bad target, without a token", async () => {
  const tk = tokens()
  const off = await route({ routeKey: "GET /rpdata/silent-login", requestContext: authed() }, deps(client(), { tokens: tk }), silent)
  assert.equal(off.statusCode, 503)
  assert.equal(body(off).code, "RPDATA_SILENT_UNAVAILABLE")
  for (const q of [{ page: "admin" }, { page: "property" }, { page: "property", propertyId: "x1" }]) {
    const bad = await route(
      { routeKey: "GET /rpdata/silent-login", queryStringParameters: q, requestContext: authed() },
      deps(client(), { tokens: tk, silent: silentCreds }),
      silent,
    )
    assert.equal(bad.statusCode, 400)
  }
  assert.deepEqual(tk.calls, [])
})

test("GET /rpdata/silent-login for an unlinked user is 409", async () => {
  const tk = tokens({ async accessToken() { throw new RpDataError(409, "RPDATA_NOT_LINKED", "RP Data not linked") } })
  const r = await route(
    { routeKey: "GET /rpdata/silent-login", requestContext: authed() },
    deps(client(), { tokens: tk, silent: silentCreds }),
    silent,
  )
  assert.equal(r.statusCode, 409)
  assert.equal(body(r).code, "RPDATA_NOT_LINKED")
})

test("GET /legal/disclaimers returns the sections", async () => {
  const r = await route({ routeKey: "GET /legal/disclaimers" }, deps(client()), silent)
  assert.equal(r.statusCode, 200)
  assert.deepEqual(body(r), { sections: [{ key: "clData_anz", title: "Cotality General Disclaimer", paragraphs: ["p1"] }] })
})

test("GET /listings?market=off lists every property minus the ones for sale", async () => {
  const r = await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Seven Hills", market: "off" } },
    deps(client()),
    silent,
  )
  assert.equal(r.statusCode, 200)
  const b = body(r)
  assert.equal(b.market, "off")
  assert.deepEqual(b.listings.map((l: { cotalityId: number }) => l.cotalityId), [6])
  assert.equal(b.listings[0].market, "off")
  assert.equal(b.total, 49)
  assert.equal(b.totalPages, 3)
})

test("GET /listings without market still uses the for-sale search", async () => {
  let all = 0
  const r = await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Seven Hills" } },
    deps(client({ async searchAll() { all++; return {} } })),
    silent,
  )
  assert.equal(body(r).market, "on")
  assert.equal(all, 0)
})

test("GET /listings?market=bad is 400", async () => {
  const r = await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Seven Hills", market: "sold" } },
    deps(client()),
    silent,
  )
  assert.equal(r.statusCode, 400)
})

test("GET /listings/{id}/sales returns the sales history", async () => {
  const ok = await route({ routeKey: "GET /listings/{id}/sales", pathParameters: { id: "5" } }, deps(client()), silent)
  assert.equal(ok.statusCode, 200)
  assert.deepEqual(body(ok), { sales: [{ date: "2012-09-08", price: 1442000, priceWithheld: false, agency: "McGrath" }] })
  const none = await route(
    { routeKey: "GET /listings/{id}/sales", pathParameters: { id: "5" } },
    deps(client({ async salesHistory() { return null } })),
    silent,
  )
  assert.equal(none.statusCode, 200)
  assert.deepEqual(body(none), { sales: [] })
  const bad = await route({ routeKey: "GET /listings/{id}/sales", pathParameters: { id: "x" } }, deps(client()), silent)
  assert.equal(bad.statusCode, 400)
})

test("off-market listings and sales use the user token in user mode and the client with ?auth=client", async () => {
  const seen: (string | undefined)[] = []
  const c = client({
    async suggestLocality(_q, t) { seen.push(t); return { localityId: 1, name: "Blacktown NSW 2148" } },
    async searchForSale(_l, _q, t) { seen.push(t); return {} },
    async searchAll(_l, _q, t) { seen.push(t); return {} },
    async salesHistory(_id, t) { seen.push(t); return {} },
  })
  const user = deps(c, { dataAuth: "user" })
  await route({ routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown", market: "off" }, requestContext: authed() }, user, silent)
  await route({ routeKey: "GET /listings/{id}/sales", pathParameters: { id: "5" }, requestContext: authed() }, user, silent)
  assert.deepEqual(seen, ["user-token", "user-token", "user-token", "user-token"])
  seen.length = 0
  const skip = deps(c, { dataAuth: "user", skipEmails: ["trong@eronka.com"] })
  await route({ routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown", market: "off", auth: "client" }, requestContext: staff() }, skip, silent)
  await route({ routeKey: "GET /listings/{id}/sales", pathParameters: { id: "5" }, queryStringParameters: { auth: "client" }, requestContext: staff() }, skip, silent)
  assert.deepEqual(seen, [undefined, undefined, undefined, undefined])
})

test('a rejected RP Data token on the all-properties search is 502 "Cotality rejected the RP Data token"', async () => {
  const r = await route(
    { routeKey: "GET /listings", queryStringParameters: { suburb: "Blacktown", market: "off" }, requestContext: authed() },
    deps(client({ async searchAll() { throw new CotalityError(401, "user token rejected", true) } }), { dataAuth: "user" }),
    silent,
  )
  assert.equal(r.statusCode, 502)
  assert.deepEqual(body(r), { error: "Cotality rejected the RP Data token" })
})

test("deps.activeIds is used when given, so the cache lives across requests", async () => {
  let calls = 0
  const activeIds = async () => { calls++; return { ids: new Set([5]), total: 1 } }
  const d = deps(client(), { activeIds })
  await route({ routeKey: "GET /listings", queryStringParameters: { suburb: "Seven Hills", market: "off" } }, d, silent)
  assert.equal(calls, 1)
})

test("a 403 on the user's RP Data token says the account lacks access", async () => {
  const r = await route(
    { routeKey: "GET /listings/{id}/sales", pathParameters: { id: "5" }, requestContext: authed() },
    deps(client({ async salesHistory() { throw new CotalityError(403, "Cotality responded 403", true) } }), { dataAuth: "user" }),
    silent,
  )
  assert.equal(r.statusCode, 403)
  assert.deepEqual(body(r), { error: "Your RP Data account doesn't have access to this Cotality data" })
})

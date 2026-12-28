import { afterEach, test } from "node:test"
import assert from "node:assert/strict"
import { alertsUrl, AlertsApiError, fetchAlertPrefs, legacyPrefs, saveAlertPrefs } from "./alert-api.ts"

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })
const reply = (status: number, body: unknown) => {
  const calls: { url: string; init?: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  return calls
}
const alert = (id: string) => ({
  id, criteria: { suburbs: [{ name: "Marrickville", postcode: 2204 }], minFrontage: 0, minLandSize: 0 }, frequency: "Daily digest", active: true,
})

test("builds the URL without doubled slashes", () => {
  assert.equal(alertsUrl("https://api.test/"), "https://api.test/alerts")
})

test("GET sends the token and reads the prefs, keeping lastSentOn", async () => {
  const calls = reply(200, { designIds: ["terraces-01"], alerts: [{ ...alert("a"), lastSentOn: "2026-12-28" }] })
  const p = await fetchAlertPrefs("https://api.test", "tok")
  assert.equal((calls[0].init?.headers as Record<string, string>).Authorization, "Bearer tok")
  assert.equal(p.alerts[0].lastSentOn, "2026-12-28")
})

test("PUT sends JSON", async () => {
  const calls = reply(200, { designIds: [], alerts: [] })
  await saveAlertPrefs("https://api.test", "tok", { designIds: ["semis-01"], alerts: [] })
  assert.equal(calls[0].init?.method, "PUT")
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { designIds: ["semis-01"], alerts: [] })
})

test("errors carry the API's message and status", async () => {
  reply(400, { error: "At most 10 suburbs across all alerts (11 given)" })
  await assert.rejects(saveAlertPrefs("https://api.test", "t", { designIds: [], alerts: [] }), (e: AlertsApiError) =>
    e.status === 400 && /At most 10 suburbs/.test(e.message))
  reply(404, { error: "Not found" })
  await assert.rejects(fetchAlertPrefs("https://api.test", "t"), (e: AlertsApiError) => e.status === 404)
  globalThis.fetch = (async () => { throw new TypeError("offline") }) as typeof fetch
  await assert.rejects(fetchAlertPrefs("https://api.test", "t"), (e: AlertsApiError) => e.status === 0)
})

test("a malformed reply is an error, not empty settings", async () => {
  reply(200, { alerts: "nope" })
  await assert.rejects(fetchAlertPrefs("https://api.test", "t"), /Unexpected response/)
})

test("browser-saved settings upload once: listing alerts and designs only", () => {
  const zoning = { id: "a1", title: "t", description: "d", category: "zoning", active: true, frequency: "Real-time", lastTriggered: "x" }
  const listing = { ...alert("la-1"), title: "t", description: "d", category: "listing", frequency: "Real-time", lastTriggered: "Not yet" }
  const p = legacyPrefs([zoning, listing], ["terraces-01", "x"])
  assert.deepEqual(p?.designIds, ["terraces-01"])
  assert.equal(p?.alerts.length, 1)
  assert.equal(p?.alerts[0].frequency, "Daily digest")
  assert.equal(legacyPrefs([zoning], []), null)
  assert.equal(legacyPrefs(null, null), null)
})

test("browser-saved alerts the API would refuse are dropped, designs kept", () => {
  const many = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ name: `S${from + i}`, postcode: from + i }))
  const a = { ...alert("a"), criteria: { suburbs: many(6, 0), minFrontage: 0, minLandSize: 0 } }
  const b = { ...alert("b"), criteria: { suburbs: many(6, 10), minFrontage: 0, minLandSize: 0 } }
  assert.deepEqual(legacyPrefs([a, b], ["semis-01"]), { designIds: ["semis-01"], alerts: [] })
  assert.equal(legacyPrefs([a, b], []), null)
})

import { test } from "node:test"
import assert from "node:assert/strict"
import { formatSentOn, fromAlertItem, mergeSent, parsePrefs, PrefsError, toAlertItem } from "./alert-prefs.ts"

const marrickville = { name: "Marrickville", postcode: 2204 }
const alert = (id: string, suburbs = [marrickville], extra: Record<string, unknown> = {}) => ({
  id,
  criteria: { suburbs, minFrontage: 0, minLandSize: 0 },
  frequency: "Daily digest",
  active: true,
  ...extra,
})

test("reads a valid body, normalising designs and criteria", () => {
  const p = parsePrefs({
    designIds: ["terraces-01", "bogus", "terraces-01"],
    alerts: [
      alert("a1", undefined, {
        criteria: { suburbs: [marrickville, { name: " marrickville ", postcode: 2204 }], minFrontage: -3, minLandSize: 600.4 },
      }),
    ],
  })
  assert.deepEqual(p.designIds, ["terraces-01"])
  assert.deepEqual(p.alerts[0].criteria, { suburbs: [marrickville], minFrontage: 0, minLandSize: 600 })
  assert.equal(p.alerts[0].frequency, "Daily digest")
})

test("an old Real-time alert reads as daily", () => {
  assert.equal(parsePrefs({ alerts: [alert("a", undefined, { frequency: "Real-time" })] }).alerts[0].frequency, "Daily digest")
  assert.equal(parsePrefs({ alerts: [alert("a", undefined, { frequency: "Weekly" })] }).alerts[0].frequency, "Weekly")
})

test("rejects shapes it can't read", () => {
  for (const bad of [null, "x", { alerts: "x" }, { alerts: [{ id: "has space", criteria: {} }] }, { alerts: [alert("a"), alert("a")] }]) {
    assert.throws(() => parsePrefs(bad), PrefsError)
  }
  assert.throws(() => parsePrefs({ alerts: [alert("a", [])] }), /no suburbs/)
  assert.throws(() => parsePrefs({ alerts: Array.from({ length: 21 }, (_, i) => alert(`a${i}`)) }), /At most 20 alerts/)
})

test("more than 10 suburbs across alerts is refused; a shared suburb counts once", () => {
  const sub = (i: number) => ({ name: `Suburb ${i}`, postcode: 2000 + i })
  const six = Array.from({ length: 6 }, (_, i) => sub(i))
  const five = Array.from({ length: 5 }, (_, i) => sub(i + 6))
  assert.throws(() => parsePrefs({ alerts: [alert("a", six), alert("b", five)] }), /At most 10 suburbs/)
  assert.equal(parsePrefs({ alerts: [alert("a", six), alert("b", [...five.slice(0, 4), six[0]])] }).alerts.length, 2)
})

test("a client can't set lastSentOn; the stored value is carried over", () => {
  const body = parsePrefs({ alerts: [alert("a", undefined, { lastSentOn: "2099-01-01" }), alert("b")] })
  assert.equal(body.alerts[0].lastSentOn, undefined)
  const stored = parsePrefs({ alerts: [alert("a", undefined, { lastSentOn: "2026-12-20" })] }, true)
  const merged = mergeSent(body, stored)
  assert.equal(merged.alerts[0].lastSentOn, "2026-12-20")
  assert.equal(merged.alerts[1].lastSentOn, undefined)
  assert.equal(parsePrefs({ alerts: [alert("a", undefined, { lastSentOn: "yesterday" })] }, true).alerts[0].lastSentOn, undefined)
})

test("converts to and from the app's alert cards", () => {
  const stored = parsePrefs({ alerts: [alert("a", undefined, { lastSentOn: "2026-12-28" })] }, true).alerts[0]
  const item = toAlertItem(stored)
  assert.equal(item.lastTriggered, "28 Dec 2026")
  assert.equal(item.category, "listing")
  assert.deepEqual(fromAlertItem(item), { id: "a", criteria: stored.criteria, frequency: "Daily digest", active: true })
  assert.equal(fromAlertItem({ ...item, criteria: undefined }), null)
  assert.equal(formatSentOn("2026-01-05"), "5 Jan 2026")
})

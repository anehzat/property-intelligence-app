import { test } from "node:test"
import assert from "node:assert/strict"
import type { CotalityClient } from "../cotality.ts"
import type { ListingsQuery } from "../types.ts"
import type { EvalDeps } from "./evaluate.ts"
import { runDigest, type RunDeps, type Mail } from "./run.ts"
import type { SeenStore } from "./seen.ts"
import { createMemoryPrefsStore, createMemorySentStore, type PrefsRecord } from "../alerts-store.ts"

const summary = (id: number) => ({
  propertySummary: { id, coordinate: { latitude: -33.9, longitude: 151.1 }, propertyType: "HOUSE", attributes: { landArea: 500 } },
})
const client = (fail = false) => {
  let n = 0
  return ({
    async suggestLocality(q: string) {
      if (fail) throw new Error("Cotality down")
      return { localityId: 1, name: q }
    },
    async searchForSale(_id: number, q: ListingsQuery) {
      return { _embedded: { propertySummaryList: q.types.length ? [summary(++n)] : [] }, page: { totalPages: 1, totalElements: 9 } }
    },
  }) as unknown as CotalityClient
}

const evalDeps: EvalDeps = {
  area: async () => "lmr",
  frontage: async () => 13,
  checks: async () => ({ lot: null, controls: { zoning: ["R2 Low Density Residential"], fsr: [], height: [], minLot: [] }, restrictions: [] }),
}
const seen = (): SeenStore => {
  const m = new Map<string, string>()
  return { getMany: async (ids) => new Map(ids.filter((i) => m.has(i)).map((i) => [i, m.get(i)!])), putIfAbsent: async (i, d) => void m.set(i, d) }
}

function deps(over: Partial<RunDeps> = {}) {
  const sent: Mail[] = []
  const d: RunDeps = {
    client: client(),
    evalDeps,
    seen: seen(),
    legal: async () => [{ key: "k", title: "Cotality General Disclaimer", paragraphs: ["p"] }],
    send: async (m) => void sent.push(m),
    now: () => new Date("2026-12-22T21:00:00Z"),
    config: {
      suburbs: ["Marrickville NSW 2204", "Petersham NSW 2049"],
      to: ["anehzat@eronka.com", "trong@eronka.com"],
      alertTo: ["trong@eronka.com"],
      logoUrl: "https://next.eronka.com/cotality-logo.png",
    },
    ...over,
  }
  return { d, sent }
}

test("sends one digest to both recipients, dated in Sydney", async () => {
  const { d, sent } = deps()
  const r = await runDigest(d)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].to, ["anehzat@eronka.com", "trong@eronka.com"])
  assert.match(sent[0].subject, /2026-12-23 · 2 lots \(2 new\)/)
  assert.deepEqual(r, { sent: 1, qualifying: 2, userEmails: 0, userFailures: 0 })
})

test("when every suburb fails, alerts trong only and throws", async () => {
  const { d, sent } = deps({ client: client(true) })
  await assert.rejects(runDigest(d), /every suburb failed/)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].to, ["trong@eronka.com"])
  assert.match(sent[0].subject, /failed/i)
  assert.match(sent[0].text, /Cotality down/)
})

test("an unexpected error alerts trong only and rethrows", async () => {
  const { d, sent } = deps({ seen: { getMany: async () => { throw new Error("ddb") }, putIfAbsent: async () => {} } })
  await assert.rejects(runDigest(d), /ddb/)
  assert.deepEqual(sent.map((m) => m.to), [["trong@eronka.com"]])
})

test("a legal fetch failure still sends, with the stored disclaimer copy", async () => {
  const { d, sent } = deps({ legal: async () => { throw new Error("legal down") } })
  await runDigest(d)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].to, ["anehzat@eronka.com", "trong@eronka.com"])
  assert.match(sent[0].html, /Cotality General Disclaimer/)
  assert.match(sent[0].html, /Australian Copyright Notice/)
})

test("a listing whose NSW checks fail is named in the digest", async () => {
  const { d, sent } = deps({ evalDeps: { ...evalDeps, checks: async () => { throw new Error("403") } } })
  await runDigest(d)
  assert.match(sent[0].text, /Could not be checked today/)
  assert.match(sent[0].text, /Zoning not checked/)
})

// ---- user alert emails ----

const user = (over: Partial<PrefsRecord> = {}, alert: Record<string, unknown> = {}): PrefsRecord => ({
  userId: "u1",
  email: "builder@example.com",
  name: "Pat",
  updatedAt: 5,
  prefs: {
    designIds: ["semis-01"],
    alerts: [{
      id: "a1",
      criteria: { suburbs: [{ name: "Marrickville", postcode: 2204 }], minFrontage: 0, minLandSize: 0 },
      frequency: "Daily digest",
      active: true,
      ...alert,
    } as PrefsRecord["prefs"]["alerts"][number]],
  },
  ...over,
})
const withUsers = (records: PrefsRecord[], over: Partial<RunDeps> = {}) => {
  const prefs = createMemoryPrefsStore(records)
  const sentStore = createMemorySentStore()
  const r = deps({ prefs, sent: sentStore, ...over })
  return { ...r, prefs, sentStore }
}

test("a user whose design fits gets their own email", async () => {
  const { d, sent, prefs, sentStore } = withUsers([user()])
  const r = await runDigest(d)
  assert.equal(r.userEmails, 1)
  const mail = sent.find((m) => m.to[0] === "builder@example.com")!
  assert.match(mail.subject, /1 new site for Semis 01 · 2026-12-23/)
  assert.match(mail.text, /Semis 01 · 3-4 bed · 2 homes/)
  assert.match(mail.html, /Cotality General Disclaimer/)
  assert.match(mail.html, /cotality-logo\.png/)
  assert.match(mail.text, /https:\/\/next\.eronka\.com\/alerts\//)
  assert.equal(sentStore.dump().size, 1)
  assert.equal((await prefs.get("u1"))?.prefs.alerts[0].lastSentOn, "2026-12-23")
})

test("the next run sends nothing when there's nothing new, then only the new listing", async () => {
  let ids = [1]
  const fixed = {
    ...client(),
    searchForSale: async (_i: number, q: ListingsQuery) => ({
      _embedded: { propertySummaryList: q.types.length ? ids.map(summary) : [] },
      page: { totalPages: 1, totalElements: 9 },
    }),
  } as unknown as CotalityClient
  const { d, sent } = withUsers([user()], { client: fixed })
  const toUser = () => sent.filter((m) => m.to[0] === "builder@example.com")
  assert.equal((await runDigest(d)).userEmails, 1)
  assert.equal((await runDigest(d)).userEmails, 0)
  ids = [1, 2]
  assert.equal((await runDigest(d)).userEmails, 1)
  assert.match(toUser()[1].subject, /1 new site/)
})

test("no email when none of the user's designs fit", async () => {
  // A 500 m² lot is below Manor Homes 01's 625 m² minimum in LMR.
  const { d, sent } = withUsers([user({ prefs: { ...user().prefs, designIds: ["manor-homes-01"] } })])
  const r = await runDigest(d)
  assert.equal(r.userEmails, 0)
  assert.ok(!sent.some((m) => m.to.includes("builder@example.com")))
})

test("frontage and land minimums are applied", async () => {
  for (const [alert, emails] of [[{ criteria: { suburbs: [{ name: "Marrickville", postcode: 2204 }], minFrontage: 15, minLandSize: 0 } }, 0],
    [{ criteria: { suburbs: [{ name: "Marrickville", postcode: 2204 }], minFrontage: 0, minLandSize: 501 } }, 0],
    [{ criteria: { suburbs: [{ name: "Marrickville", postcode: 2204 }], minFrontage: 13, minLandSize: 500 } }, 1]] as const) {
    const { d } = withUsers([user({}, alert)])
    assert.equal((await runDigest(d)).userEmails, emails, JSON.stringify(alert))
  }
})

test("a weekly alert goes out on Mondays only, Sydney time", async () => {
  const wed = withUsers([user({}, { frequency: "Weekly" })])
  assert.equal((await runDigest(wed.d)).userEmails, 0)
  // 2026-12-27T21:00Z is Monday 28 Dec, 08:00 in Sydney.
  const mon = withUsers([user({}, { frequency: "Weekly" })], { now: () => new Date("2026-12-27T21:00:00Z") })
  assert.equal((await runDigest(mon.d)).userEmails, 1)
})

test("paused alerts and users without a verified email get nothing", async () => {
  assert.equal((await runDigest(withUsers([user({}, { active: false })]).d)).userEmails, 0)
  assert.equal((await runDigest(withUsers([user({ email: null })]).d)).userEmails, 0)
})

test("a suburb only a user watches is searched too, without changing the team digest", async () => {
  const queries: string[] = []
  const c = client()
  const tracking = { ...c, suggestLocality: async (q: string) => { queries.push(q); return c.suggestLocality(q) } } as unknown as CotalityClient
  const glebe = user({}, { criteria: { suburbs: [{ name: "Glebe", postcode: 2037 }], minFrontage: 0, minLandSize: 0 } })
  const { d, sent } = withUsers([glebe], { client: tracking })
  const r = await runDigest(d)
  assert.deepEqual(queries, ["Marrickville NSW 2204", "Petersham NSW 2049", "Glebe NSW 2037"])
  assert.equal(r.qualifying, 2)
  assert.match(sent[0].subject, /2 lots \(2 new\)/)
  assert.doesNotMatch(sent[0].text, /Glebe/)
  assert.match(sent.find((m) => m.to[0] === "builder@example.com")!.text, /== Glebe \(1\) ==/)
})

test("a failed user email is reported to the operator and doesn't fail the run", async () => {
  const sentMail: Mail[] = []
  const { d } = withUsers([user(), user({ userId: "u2", email: "other@example.com" })], {
    send: async (m) => {
      if (m.to[0] === "builder@example.com") throw new Error("Email address is not verified")
      sentMail.push(m)
    },
  })
  const r = await runDigest(d)
  assert.equal(r.userEmails, 1)
  assert.equal(r.userFailures, 1)
  const alert = sentMail.find((m) => /alert emails had problems/.test(m.subject))
  assert.deepEqual(alert?.to, ["trong@eronka.com"])
  assert.match(alert!.text, /user u1 failed: .*not verified/)
})

test("unreadable alert settings still send the team digest and tell the operator", async () => {
  const prefs = { ...createMemoryPrefsStore(), all: async () => { throw new Error("scan denied") } }
  const { d, sent } = deps({ prefs, sent: createMemorySentStore() })
  const r = await runDigest(d)
  assert.equal(r.sent, 1)
  assert.ok(sent.some((m) => /alert emails had problems/.test(m.subject) && /scan denied/.test(m.text)))
})

test("a user's edit during the run wins over the digest's lastSentOn write", async () => {
  const { d, prefs } = withUsers([user()])
  const realPut = prefs.putIfUnchanged
  prefs.putIfUnchanged = async (rec, expected) => {
    await prefs.put({ ...(await prefs.get("u1"))!, updatedAt: 99 })
    return realPut(rec, expected)
  }
  await runDigest(d)
  assert.equal((await prefs.get("u1"))?.prefs.alerts[0].lastSentOn, undefined)
})

test("parseTestRecipients: no `to` is a normal run; a valid list is a test run; anything else refuses", async () => {
  const { parseTestRecipients } = await import("./run.ts")
  assert.equal(parseTestRecipients(undefined), null)
  assert.equal(parseTestRecipients({}), null)
  assert.deepEqual(parseTestRecipients({ to: [" trong@eronka.com "] }), ["trong@eronka.com"])
  // A typo must never fall back to the normal run, which emails every recipient and user.
  assert.throws(() => parseTestRecipients({ to: [] }), /at least one/)
  assert.throws(() => parseTestRecipients({ to: "trong@eronka.com" }), /list/)
  assert.throws(() => parseTestRecipients({ to: ["not-an-email"] }), /not-an-email/)
  assert.throws(() => parseTestRecipients({ to: Array(6).fill("a@b.co") }), /at most 5/)
})

test("a test run sends only the team digest to the given address and stores nothing", async () => {
  const { testRunDeps } = await import("./run.ts")
  const puts: string[] = []
  const store: SeenStore = { getMany: async () => new Map(), putIfAbsent: async (id) => void puts.push(id) }
  const prefs = createMemoryPrefsStore([user()])
  const sentStore = createMemorySentStore()
  const { d, sent } = deps({ seen: store, prefs, sent: sentStore })
  const r = await runDigest(testRunDeps(d, ["trong@eronka.com"]))
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].to, ["trong@eronka.com"])
  assert.match(sent[0].subject, /^NEXT opportunities · 2026-12-23 · 2 lots \(2 new\)/)
  assert.equal(r.userEmails, 0)
  assert.deepEqual(puts, [])
  // The real run afterwards still sees the user's listings as unsent.
  const real = deps({ prefs, sent: sentStore })
  assert.equal((await runDigest(real.d)).userEmails, 1)
})

import { test } from "node:test"
import assert from "node:assert/strict"
import type { CotalityClient } from "../cotality.ts"
import type { ListingsQuery } from "../types.ts"
import type { EvalDeps } from "./evaluate.ts"
import { runDigest, type RunDeps, type Mail } from "./run.ts"
import type { SeenStore } from "./seen.ts"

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
  assert.deepEqual(r, { sent: 1, qualifying: 2 })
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

import { test } from "node:test"
import assert from "node:assert/strict"
import { markSeen, sydneyDate, type SeenStore } from "./seen.ts"

function memoryStore() {
  const rows = new Map<string, string>()
  const batches: number[] = []
  const store: SeenStore = {
    async getMany(ids) {
      batches.push(ids.length)
      return new Map(ids.filter((id) => rows.has(id)).map((id) => [id, rows.get(id)!]))
    },
    async putIfAbsent(id, date) {
      if (!rows.has(id)) rows.set(id, date)
    },
  }
  return { store, rows, batches }
}

test("same-day rerun keeps NEW, next day clears it", async () => {
  const { store } = memoryStore()
  assert.deepEqual([...(await markSeen(["a", "b"], "2026-12-23", store))].sort(), ["a", "b"])
  assert.deepEqual([...(await markSeen(["a", "b"], "2026-12-23", store))].sort(), ["a", "b"], "08:00 run after the manual send")
  assert.deepEqual([...(await markSeen(["a", "b", "c"], "2026-12-24", store))], ["c"])
})

test("sydneyDate uses Sydney's calendar day, not UTC", () => {
  assert.equal(sydneyDate(new Date("2026-12-22T21:30:00Z")), "2026-12-23")
  assert.equal(sydneyDate(new Date("2026-06-30T13:59:00Z")), "2026-06-30")
  assert.equal(sydneyDate(new Date("2026-06-30T14:01:00Z")), "2026-07-01")
})

test("reads the store in chunks of at most 100 ids", async () => {
  const { store, batches } = memoryStore()
  const ids = Array.from({ length: 250 }, (_, i) => `id-${i}`)
  const fresh = await markSeen(ids, "2026-12-23", store)
  assert.equal(fresh.size, 250)
  assert.deepEqual(batches, [100, 100, 50])
})

test("no ids, no store calls", async () => {
  const { store, batches } = memoryStore()
  assert.equal((await markSeen([], "2026-12-23", store)).size, 0)
  assert.deepEqual(batches, [])
})

// When the digest first listed each property, so a listing is NEW only on the Sydney day it first appeared.
import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb"
import { BatchGetCommand, DynamoDBDocumentClient, PutCommand, type BatchGetCommandOutput } from "@aws-sdk/lib-dynamodb"

export interface SeenStore {
  /** id → first-seen date for the ids already stored. At most 100 ids per call. */
  getMany(ids: string[]): Promise<Map<string, string>>
  /** Stores the date unless the id already has one. */
  putIfAbsent(id: string, date: string): Promise<void>
}

const CHUNK = 100

/** "YYYY-MM-DD" in Australia/Sydney. */
export function sydneyDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(now)
}

/** Records unseen ids as first seen `today`; returns the ids whose first-seen day is `today`. */
export async function markSeen(ids: string[], today: string, store: SeenStore): Promise<Set<string>> {
  const fresh = new Set<string>()
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK)
    const known = await store.getMany(chunk)
    for (const id of chunk) {
      const first = known.get(id)
      if (first === undefined) await store.putIfAbsent(id, today)
      if (first === undefined || first === today) fresh.add(id)
    }
  }
  return fresh
}

export function createDynamoSeenStore(table: string, doc = DynamoDBDocumentClient.from(new DynamoDBClient({}))): SeenStore {
  return {
    async getMany(ids) {
      const out = new Map<string, string>()
      let keys: Record<string, unknown>[] | undefined = ids.map((propertyId) => ({ propertyId }))
      // BatchGet may hand back unprocessed keys under load; retry them a few times.
      for (let attempt = 0; keys?.length && attempt < 5; attempt++) {
        const r: BatchGetCommandOutput = await doc.send(new BatchGetCommand({ RequestItems: { [table]: { Keys: keys } } }))
        for (const item of r.Responses?.[table] ?? []) out.set(String(item.propertyId), String(item.firstSeen))
        keys = r.UnprocessedKeys?.[table]?.Keys
      }
      if (keys?.length) throw new Error(`DynamoDB left ${keys.length} keys unprocessed`)
      return out
    },
    async putIfAbsent(id, date) {
      try {
        await doc.send(
          new PutCommand({
            TableName: table,
            Item: { propertyId: id, firstSeen: date },
            ConditionExpression: "attribute_not_exists(propertyId)",
          }),
        )
      } catch (e) {
        if (!(e instanceof ConditionalCheckFailedException)) throw e
      }
    },
  }
}

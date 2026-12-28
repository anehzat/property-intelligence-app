// Each staff user's alert settings (designs and listing alerts) and which listings their alert email already sent.
import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  BatchGetCommand,
  BatchWriteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
  type BatchGetCommandOutput,
  type BatchWriteCommandOutput,
  type ScanCommandOutput,
} from "@aws-sdk/lib-dynamodb"
import { parsePrefs, type AlertPrefs } from "../../lib/alert-prefs.ts"

export interface PrefsRecord {
  /** Cognito sub. */
  userId: string
  /** Verified Cognito email the alert email goes to; null when the email isn't verified. */
  email: string | null
  name: string | null
  prefs: AlertPrefs
  /** ms; also the version a digest write checks, so it never overwrites an edit made during the run. */
  updatedAt: number
}

export interface PrefsStore {
  get(userId: string): Promise<PrefsRecord | null>
  put(rec: PrefsRecord): Promise<void>
  /** Every user with saved settings. */
  all(): Promise<PrefsRecord[]>
  /** Writes `rec` only if the stored updatedAt is still `expected`; false when the user saved in between. */
  putIfUnchanged(rec: PrefsRecord, expected: number): Promise<boolean>
}

export interface SentStore {
  /** The ids among `ids` already emailed to the user. */
  sentIds(userId: string, ids: string[]): Promise<Set<string>>
  record(userId: string, ids: string[], date: string): Promise<void>
}

/** A stored item read back; bad prefs read as empty rather than failing the user's page or the whole digest. */
function fromItem(item: Record<string, unknown>): PrefsRecord {
  let prefs: AlertPrefs
  try {
    prefs = parsePrefs(item.prefs, true)
  } catch {
    prefs = { designIds: [], alerts: [] }
  }
  return {
    userId: String(item.userId),
    email: typeof item.email === "string" ? item.email : null,
    name: typeof item.name === "string" ? item.name : null,
    prefs,
    updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : 0,
  }
}

export function createMemoryPrefsStore(initial: PrefsRecord[] = []): PrefsStore {
  const m = new Map(initial.map((r) => [r.userId, structuredClone(r)]))
  return {
    async get(userId) {
      const r = m.get(userId)
      return r ? structuredClone(r) : null
    },
    async put(rec) {
      m.set(rec.userId, structuredClone(rec))
    },
    async all() {
      return [...m.values()].map((r) => structuredClone(r))
    },
    async putIfUnchanged(rec, expected) {
      if ((m.get(rec.userId)?.updatedAt ?? -1) !== expected) return false
      m.set(rec.userId, structuredClone(rec))
      return true
    },
  }
}

export function createMemorySentStore(): SentStore & { dump(): Map<string, string> } {
  const m = new Map<string, string>()
  return {
    async sentIds(userId, ids) {
      return new Set(ids.filter((id) => m.has(`${userId}|${id}`)))
    },
    async record(userId, ids, date) {
      for (const id of ids) m.set(`${userId}|${id}`, date)
    },
    dump: () => m,
  }
}

const docClient = () => DynamoDBDocumentClient.from(new DynamoDBClient({}))

export function createDynamoPrefsStore(table: string, doc = docClient()): PrefsStore {
  return {
    async get(userId) {
      const r = await doc.send(new GetCommand({ TableName: table, Key: { userId } }))
      return r.Item ? fromItem(r.Item) : null
    },
    async put(rec) {
      await doc.send(new PutCommand({ TableName: table, Item: rec }))
    },
    async all() {
      const out: PrefsRecord[] = []
      let start: Record<string, unknown> | undefined
      do {
        const r: ScanCommandOutput = await doc.send(new ScanCommand({ TableName: table, ExclusiveStartKey: start }))
        for (const item of r.Items ?? []) out.push(fromItem(item))
        start = r.LastEvaluatedKey
      } while (start)
      return out
    },
    async putIfUnchanged(rec, expected) {
      try {
        await doc.send(
          new PutCommand({
            TableName: table,
            Item: rec,
            ConditionExpression: "updatedAt = :expected",
            ExpressionAttributeValues: { ":expected": expected },
          }),
        )
        return true
      } catch (e) {
        if (e instanceof ConditionalCheckFailedException) return false
        throw e
      }
    },
  }
}

/** A sent row is kept a year, so a listing that comes back on the market much later is news again. */
const SENT_TTL_S = 365 * 24 * 60 * 60

export function createDynamoSentStore(table: string, doc = docClient(), now = () => Date.now()): SentStore {
  return {
    async sentIds(userId, ids) {
      const out = new Set<string>()
      for (let i = 0; i < ids.length; i += 100) {
        let keys: Record<string, unknown>[] | undefined = ids.slice(i, i + 100).map((propertyId) => ({ userId, propertyId }))
        for (let attempt = 0; keys?.length && attempt < 5; attempt++) {
          const r: BatchGetCommandOutput = await doc.send(
            new BatchGetCommand({ RequestItems: { [table]: { Keys: keys, ProjectionExpression: "propertyId" } } }),
          )
          for (const item of r.Responses?.[table] ?? []) out.add(String(item.propertyId))
          keys = r.UnprocessedKeys?.[table]?.Keys
        }
        if (keys?.length) throw new Error(`DynamoDB left ${keys.length} keys unprocessed`)
      }
      return out
    },
    async record(userId, ids, date) {
      const expiresAt = Math.floor(now() / 1000) + SENT_TTL_S
      for (let i = 0; i < ids.length; i += 25) {
        let requests: BatchWriteCommandOutput["UnprocessedItems"] = {
          [table]: ids.slice(i, i + 25).map((propertyId) => ({
            PutRequest: { Item: { userId, propertyId, sentOn: date, expiresAt } },
          })),
        }
        for (let attempt = 0; requests?.[table]?.length && attempt < 5; attempt++) {
          const r: BatchWriteCommandOutput = await doc.send(new BatchWriteCommand({ RequestItems: requests }))
          requests = r.UnprocessedItems
        }
        if (requests?.[table]?.length) throw new Error(`DynamoDB left ${requests[table].length} writes unprocessed`)
      }
    },
  }
}

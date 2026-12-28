// A user's alert settings as the API stores them: the designs they build and their listing alerts.
// Shared by the app and the API (api/src), so it stays pure. Runtime imports need the .ts extension.
import type { AlertItem, ListingCriteria } from "./types"
import { listingAlert, MAX_ALERT_SUBURBS, normaliseCriteria, suburbsInUse } from "./alerts.ts"
import { normaliseDesignIds } from "./designs.ts"

/** The digest runs once a day, so these are the only real choices. "Weekly" goes out on Mondays. */
export const ALERT_FREQUENCIES = ["Daily digest", "Weekly"] as const
export type AlertFrequency = (typeof ALERT_FREQUENCIES)[number]
/** A generous bound on alerts per user; suburbs are what really limit them. */
export const MAX_ALERTS = 20

export interface StoredAlert {
  id: string
  criteria: ListingCriteria
  frequency: AlertFrequency
  active: boolean
  /** Sydney date the digest last emailed a match for this alert, "YYYY-MM-DD". Written by the digest only. */
  lastSentOn?: string
}

export interface AlertPrefs {
  designIds: string[]
  alerts: StoredAlert[]
}

export const emptyPrefs: AlertPrefs = { designIds: [], alerts: [] }

export class PrefsError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PrefsError"
  }
}

/** Earlier versions offered "Real-time"; the digest can't do better than daily, so it reads as daily. */
export function normaliseFrequency(f: unknown): AlertFrequency {
  return f === "Weekly" ? "Weekly" : "Daily digest"
}

const ID = /^[A-Za-z0-9_-]{1,64}$/
const DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Prefs from a request body or a stored item. Throws PrefsError for a shape that can't be read or more than
 * MAX_ALERT_SUBURBS suburbs across all alerts. `lastSentOn` is kept only when `keepSent` (stored items).
 */
export function parsePrefs(raw: unknown, keepSent = false): AlertPrefs {
  if (!raw || typeof raw !== "object") throw new PrefsError("Expected an object with designIds and alerts")
  const r = raw as { designIds?: unknown; alerts?: unknown }
  if (r.alerts !== undefined && !Array.isArray(r.alerts)) throw new PrefsError("alerts must be a list")
  const list = (r.alerts as unknown[] | undefined) ?? []
  if (list.length > MAX_ALERTS) throw new PrefsError(`At most ${MAX_ALERTS} alerts`)
  const alerts: StoredAlert[] = []
  for (const a of list) {
    const x = a as Partial<StoredAlert> | null
    if (!x || typeof x.id !== "string" || !ID.test(x.id)) throw new PrefsError("Each alert needs an id of letters, digits, - or _")
    if (alerts.some((y) => y.id === x.id)) throw new PrefsError(`Duplicate alert id ${x.id}`)
    if (!x.criteria || typeof x.criteria !== "object") throw new PrefsError(`Alert ${x.id} has no criteria`)
    const criteria = normaliseCriteria(x.criteria)
    if (criteria.suburbs.length === 0) throw new PrefsError(`Alert ${x.id} watches no suburbs`)
    const out: StoredAlert = {
      id: x.id,
      criteria,
      frequency: normaliseFrequency(x.frequency),
      active: x.active !== false,
    }
    if (keepSent && typeof x.lastSentOn === "string" && DATE.test(x.lastSentOn)) out.lastSentOn = x.lastSentOn
    alerts.push(out)
  }
  const watched = suburbsInUse(alerts.map((a) => toAlertItem(a)))
  if (watched.length > MAX_ALERT_SUBURBS) {
    throw new PrefsError(`At most ${MAX_ALERT_SUBURBS} suburbs across all alerts (${watched.length} given)`)
  }
  return { designIds: normaliseDesignIds(r.designIds), alerts }
}

/** Saved prefs with each alert's lastSentOn carried over from what was stored, since only the digest writes it. */
export function mergeSent(next: AlertPrefs, stored: AlertPrefs | null): AlertPrefs {
  const sent = new Map((stored?.alerts ?? []).map((a) => [a.id, a.lastSentOn]))
  return {
    ...next,
    alerts: next.alerts.map((a) => {
      const { lastSentOn: _ignored, ...rest } = a
      const on = sent.get(a.id)
      return on ? { ...rest, lastSentOn: on } : rest
    }),
  }
}

/** "28 Dec 2026" for the card, from a Sydney date. */
export function formatSentOn(date: string): string {
  const [y, m, d] = date.split("-").map(Number)
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1]
  return month ? `${d} ${month} ${y}` : date
}

export function toAlertItem(a: StoredAlert): AlertItem {
  return listingAlert(a.id, a.criteria, a.frequency, {
    active: a.active,
    lastTriggered: a.lastSentOn ? formatSentOn(a.lastSentOn) : "Not yet",
  })
}

export function fromAlertItem(a: AlertItem): StoredAlert | null {
  if (!a.criteria) return null
  return { id: a.id, criteria: a.criteria, frequency: normaliseFrequency(a.frequency), active: a.active }
}

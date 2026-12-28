// Listing alerts: the suburbs a user watches, checked against the Pattern Book designs they build
// (chosen in Settings) and optional frontage and land size minimums.
import type { AlertItem, ListingCriteria } from "./types"
import type { SuburbPick } from "./suburb-search"
import { sameSuburb } from "./suburb-search.ts"
import { designPhrase } from "./designs.ts"

/** Minimum frontage choices in metres; 0 is Any. */
export const alertFrontageOptions = [0, 10, 12, 15, 18, 20, 25]
/** Minimum land size choices in m²; 0 is Any. */
export const alertLandSizeOptions = [0, 300, 450, 600, 800, 1000, 1500]
export const alertFrequencies = ["Real-time", "Daily digest", "Weekly"] as const
/** Suburbs one user may watch across all their alerts (agreed with the PO). */
export const MAX_ALERT_SUBURBS = 10

export const defaultCriteria: ListingCriteria = { suburbs: [], minFrontage: 0, minLandSize: 0 }

function nonNegative(n: unknown): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}

/** Criteria with duplicate suburbs dropped, the suburb count capped and sizes made whole non-negative numbers. */
export function normaliseCriteria(c: ListingCriteria): ListingCriteria {
  const suburbs: SuburbPick[] = []
  for (const s of Array.isArray(c.suburbs) ? c.suburbs : []) {
    if (typeof s?.name !== "string" || !s.name.trim()) continue
    const pick = { name: s.name.trim(), postcode: typeof s.postcode === "number" ? s.postcode : null }
    if (!suburbs.some((p) => sameSuburb(p, pick))) suburbs.push(pick)
  }
  return {
    suburbs: suburbs.slice(0, MAX_ALERT_SUBURBS),
    minFrontage: nonNegative(c.minFrontage),
    minLandSize: nonNegative(c.minLandSize),
  }
}

/** "Glebe", "Glebe and Marrickville", "Glebe, Marrickville and 2 more". */
export function suburbList(suburbs: SuburbPick[]): string {
  const names = suburbs.map((s) => s.name)
  if (names.length <= 1) return names[0] ?? ""
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`
  return `${names[0]}, ${names[1]} and ${names.length - 2} more`
}

/** "20m+ frontage, 600m²+" style phrase for the site size; "" when both are Any. */
function sizePhrase(c: ListingCriteria): string {
  const parts: string[] = []
  if (c.minFrontage > 0) parts.push(`${c.minFrontage}m+ frontage`)
  if (c.minLandSize > 0) parts.push(`${c.minLandSize.toLocaleString("en-AU")}m²+`)
  return parts.join(", ")
}

/** `designIds` are the Pattern Book designs chosen in Settings; none means any design that fits. */
export function listingAlertTitle(c: ListingCriteria, designIds: string[] = []): string {
  const size = sizePhrase(c)
  const fit = designIds.length ? ` that fit ${designPhrase(designIds)}` : ""
  const sites = size || fit ? `${size ? `${size} ` : ""}sites${fit}` : "new sites"
  const where = c.suburbs.length ? ` in ${suburbList(c.suburbs)}` : ""
  return `Notify me when ${sites} list${where}`
}

export function listingAlertDescription(c: ListingCriteria, designIds: string[] = []): string {
  const design = designIds.length ? designPhrase(designIds) : "any Pattern Book design"
  const extras: string[] = []
  if (c.minFrontage > 0) extras.push(`at least ${c.minFrontage} m of frontage`)
  if (c.minLandSize > 0) extras.push(`at least ${c.minLandSize.toLocaleString("en-AU")} m² of land`)
  const count = c.suburbs.length
  return (
    `New for-sale listings where ${design} fits${extras.length ? `, with ${extras.join(" and ")}` : ""}, ` +
    `in ${count} ${count === 1 ? "suburb" : "suburbs"}. Only sent when there's something new.`
  )
}

/** Every suburb the user's listing alerts watch, each once, leaving out the alert being edited. */
export function suburbsInUse(alerts: AlertItem[], exceptId: string | null = null): SuburbPick[] {
  const out: SuburbPick[] = []
  for (const a of alerts) {
    if (a.id === exceptId || !a.criteria) continue
    for (const s of a.criteria.suburbs) if (!out.some((p) => sameSuburb(p, s))) out.push(s)
  }
  return out
}

/** How many suburbs an alert may watch, given the per-user cap and the suburbs other alerts already watch. */
export function suburbAllowance(current: SuburbPick[], others: SuburbPick[]): number {
  const shared = current.filter((s) => others.some((o) => sameSuburb(o, s))).length
  return Math.max(0, MAX_ALERT_SUBURBS - others.length + shared)
}

/** A listing alert with its title and description written from its criteria. */
export function listingAlert(
  id: string,
  criteria: ListingCriteria,
  frequency: string,
  rest: Partial<Pick<AlertItem, "active" | "lastTriggered">> = {},
): AlertItem {
  const c = normaliseCriteria(criteria)
  return {
    id,
    title: listingAlertTitle(c),
    description: listingAlertDescription(c),
    category: "listing",
    active: rest.active ?? true,
    frequency,
    lastTriggered: rest.lastTriggered ?? "Not yet",
    criteria: c,
  }
}

function isAlert(a: unknown): a is AlertItem {
  const x = a as AlertItem | null
  return (
    !!x &&
    typeof x.id === "string" &&
    typeof x.title === "string" &&
    typeof x.description === "string" &&
    (x.category === "zoning" || x.category === "listing" || x.category === "planning") &&
    typeof x.active === "boolean" &&
    typeof x.frequency === "string" &&
    typeof x.lastTriggered === "string"
  )
}

/**
 * Alerts read back from storage: anything malformed is dropped, listing alerts get their criteria
 * normalised and their text rewritten, and a value that isn't a list gives the seed alerts.
 */
export function restoreAlerts(stored: unknown, seed: AlertItem[]): AlertItem[] {
  if (!Array.isArray(stored)) return seed
  return stored.filter(isAlert).map((a) =>
    a.criteria && typeof a.criteria === "object"
      ? listingAlert(a.id, a.criteria, a.frequency, { active: a.active, lastTriggered: a.lastTriggered })
      : a,
  )
}

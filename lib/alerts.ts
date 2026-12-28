// Listing alerts: the suburbs a user watches and the frontage and land size they want.
import type { AlertItem, ListingCriteria } from "./types"
import type { SuburbPick } from "./suburb-search"
import { sameSuburb } from "./suburb-search.ts"

/** Minimum frontage choices in metres; 0 is Any. */
export const alertFrontageOptions = [0, 10, 12, 15, 18, 20, 25]
/** Minimum land size choices in m²; 0 is Any. */
export const alertLandSizeOptions = [0, 300, 450, 600, 800, 1000, 1500]
export const alertFrequencies = ["Real-time", "Daily digest", "Weekly"] as const
/** Watching more suburbs than this makes one alert too broad to be useful. */
export const MAX_ALERT_SUBURBS = 10

export const defaultCriteria: ListingCriteria = { suburbs: [], minFrontage: 15, minLandSize: 600 }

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

export function listingAlertTitle(c: ListingCriteria): string {
  const size = sizePhrase(c)
  const where = c.suburbs.length ? ` in ${suburbList(c.suburbs)}` : ""
  return `Notify me when ${size ? `${size} sites` : "new sites"} list${where}`
}

export function listingAlertDescription(c: ListingCriteria): string {
  const frontage = c.minFrontage > 0 ? `at least ${c.minFrontage} m of street frontage` : "any frontage"
  const land = c.minLandSize > 0 ? `at least ${c.minLandSize.toLocaleString("en-AU")} m² of land` : "any land size"
  const count = c.suburbs.length
  return `New for-sale listings with ${frontage} and ${land} in ${count} ${count === 1 ? "suburb" : "suburbs"}.`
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

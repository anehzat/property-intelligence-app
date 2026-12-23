import type { ListingsResponse, LiveCampaign, LiveListing, LiveSales } from "./types"
import { formatPriceShort } from "./format.ts"

// Suggested in the search bar; Cotality accepts any Australian suburb.
export const LIVE_SUBURBS = ["Sydney CBD", "Glebe", "Blacktown", "Quakers Hill", "Seven Hills"] as const
export const LIVE_TYPES = [
  { id: "HOUSE", label: "House" },
  { id: "UNIT", label: "Unit" },
  { id: "LAND", label: "Land" },
] as const
export const landAreaOptions = [0, 300, 500, 800, 1000]

/**
 * Free text tidied into a suburb query for Cotality's suggest service, or null if the API would refuse it.
 * Same shape check as api/src/params.ts: 2 to 60 letters, digits, spaces or ' . , -
 */
export function liveSuburbQuery(text: string): string | null {
  const q = text.trim().replace(/\s+/g, " ")
  return q.length >= 2 && q.length <= 60 && /^[\p{L}\d][\p{L}\d '.,-]*$/u.test(q) ? q : null
}

// Names people use that Cotality has no locality for, mapped to the one it does ("Sydney" → Sydney NSW 2000).
const SUBURB_ALIASES: Record<string, string> = { "sydney cbd": "Sydney" }

/** The suburb text to send to the API: Cotality's name for a known nickname, otherwise the text as given. */
export function apiSuburb(suburb: string): string {
  return SUBURB_ALIASES[suburb.trim().replace(/\s+/g, " ").toLowerCase()] ?? suburb
}

export interface LiveQuery {
  suburb: string
  types: string[]
  minLandArea: number
  page: number
  /** "on": for sale now (default). "off": every other property matching the filters. */
  market: "on" | "off"
}

export const defaultLiveQuery: LiveQuery = { suburb: "Sydney CBD", types: [], minLandArea: 0, page: 0, market: "on" }

const trim = (base: string) => base.replace(/\/+$/, "")

export function listingsUrl(base: string, q: LiveQuery, clientAuth = false): string {
  const p = new URLSearchParams({ suburb: apiSuburb(q.suburb), page: String(q.page) })
  if (q.types.length) p.set("types", q.types.join(","))
  if (q.minLandArea > 0) p.set("minLandArea", String(q.minLandArea))
  if (q.market === "off") p.set("market", "off")
  // Asks the API for the shared client credentials instead of the user's RP Data link.
  if (clientAuth) p.set("auth", "client")
  // %20, not "+", for spaces: API Gateway passes "+" through literally.
  return `${trim(base)}/listings?${p.toString().replace(/\+/g, "%20")}`
}

export function campaignUrl(base: string, cotalityId: number, clientAuth = false): string {
  return `${trim(base)}/listings/${cotalityId}/campaign${clientAuth ? "?auth=client" : ""}`
}

/** The text on a live listing's map marker. */
export function liveMarkerLabel(l: Pick<LiveListing, "price" | "method" | "market">): string {
  if (l.market === "off") return "Off market"
  return l.price !== null ? formatPriceShort(l.price) : (l.method ?? "For sale")
}

export function salesUrl(base: string, cotalityId: number, clientAuth = false): string {
  return `${trim(base)}/listings/${cotalityId}/sales${clientAuth ? "?auth=client" : ""}`
}

export function isLiveSales(x: unknown): x is LiveSales {
  return !!x && typeof x === "object" && Array.isArray((x as LiveSales).sales)
}

export function isListingsResponse(x: unknown): x is ListingsResponse {
  const r = x as ListingsResponse | null
  return !!r && typeof r === "object" && Array.isArray(r.listings) && typeof r.total === "number"
}

export function isLiveCampaign(x: unknown): x is LiveCampaign {
  return !!x && typeof x === "object" && "agentName" in x
}

export function centerOf(listings: Pick<LiveListing, "lat" | "lng">[]): [number, number] | null {
  if (!listings.length) return null
  const lat = listings.reduce((s, l) => s + l.lat, 0) / listings.length
  const lng = listings.reduce((s, l) => s + l.lng, 0) / listings.length
  return [lat, lng]
}

export class LiveError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "LiveError"
    this.status = status
  }
}

export async function fetchLive<T>(
  url: string,
  token: string,
  guard: (x: unknown) => x is T,
): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  } catch {
    throw new LiveError(0, "Can't reach the N3X7 API.")
  }
  const body: unknown = await r.json().catch(() => null)
  if (!r.ok) {
    const msg = (body as { error?: unknown } | null)?.error
    throw new LiveError(
      r.status,
      r.status === 401
        ? "Your session has expired. Sign in again."
        : typeof msg === "string"
          ? msg
          : `Request failed (${r.status}).`,
    )
  }
  if (!guard(body)) throw new LiveError(r.status, "Unexpected response from the N3X7 API.")
  return body
}

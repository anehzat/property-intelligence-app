// Street addresses typed in the search bar, looked up in the NSW address points.
// NSW Spatial Services geocoded addressing: layer 1 holds every address as one uppercase string,
// e.g. "32 ENGLAND AVENUE MARRICKVILLE" or "1A/232 GLEBE POINT ROAD GLEBE". It allows query and CORS.
import { titleCaseSuburb } from "./suburb-at.ts"

const ADDRESS_LAYER =
  "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Geocoded_Addressing_Theme/FeatureServer/1/query"
// Two tries of 4 s keep the worst case at the 8 s the other NSW lookups allow.
const TRY_TIMEOUT_MS = 4000
/** The layer's address field is 100 characters. */
const MAX_LENGTH = 100

export interface AddressHit {
  /** "32 England Avenue Marrickville" */
  label: string
  lat: number
  lng: number
}

const STREET_TYPES: Record<string, string> = {
  ST: "STREET",
  AVE: "AVENUE",
  AV: "AVENUE",
  RD: "ROAD",
  DR: "DRIVE",
  PL: "PLACE",
  CRES: "CRESCENT",
  CT: "COURT",
  PDE: "PARADE",
  HWY: "HIGHWAY",
  LN: "LANE",
  TCE: "TERRACE",
  CL: "CLOSE",
  BVD: "BOULEVARD",
  BLVD: "BOULEVARD",
  CCT: "CIRCUIT",
  ESP: "ESPLANADE",
}

/** Starts with a street number ("32", "32a", "3/32", "3-5") followed by a word. */
export function looksLikeAddress(text: string): boolean {
  return /^\d+[a-z]?(?:[/-]\d+[a-z]?)?\s+\p{L}/iu.test(text.trim())
}

/**
 * Typed text as the start of an NSW address string, safe inside a SQL string literal.
 * Only the first street-type abbreviation after the street name is expanded, so suburbs and street
 * names starting with "St" stay as typed: "32 King St St Peters" → "32 KING STREET ST PETERS".
 */
export function normaliseAddress(text: string): string {
  const q = text
    .normalize("NFC")
    .toUpperCase()
    .replace(/[^\p{L}\d /'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+\d{4}$/, "")
    .replace(/\s+NSW$/, "")
  const tokens = q.split(" ")
  const i = tokens.findIndex((t, idx) => idx >= 2 && t in STREET_TYPES)
  if (i >= 0) tokens[i] = STREET_TYPES[tokens[i]]
  // Cut before quotes are doubled, so a doubled quote is never split in half.
  return tokens.join(" ").slice(0, MAX_LENGTH).trimEnd().replace(/'/g, "''")
}

export function addressSearchUrl(text: string, limit = 5): string {
  const p = new URLSearchParams({
    where: `address LIKE '${normaliseAddress(text)}%'`,
    outFields: "address",
    returnGeometry: "true",
    outSR: "4326",
    orderByFields: "address",
    resultRecordCount: String(limit),
    f: "json",
  })
  return `${ADDRESS_LAYER}?${p}`
}

/** The hits in a query reply, or null when the reply is an ArcGIS error (sent as HTTP 200) or has no features list. */
export function parseAddressResults(body: unknown): AddressHit[] | null {
  const b = body as { features?: unknown; error?: unknown } | null
  if (!b || typeof b !== "object" || b.error || !Array.isArray(b.features)) return null
  const features = b.features
  const hits: AddressHit[] = []
  for (const f of features as { attributes?: { address?: unknown }; geometry?: { x?: unknown; y?: unknown } }[]) {
    const address = f?.attributes?.address
    const x = f?.geometry?.x
    const y = f?.geometry?.y
    if (typeof address !== "string" || !address.trim()) continue
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) continue
    hits.push({ label: titleCaseSuburb(address.trim()), lat: y, lng: x })
  }
  return hits
}

/** One try. The service now and then leaves a request hanging, so each try gets a short timeout. */
async function tryAddresses(text: string, fetchFn: typeof fetch, timeoutMs: number): Promise<AddressHit[] | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetchFn(addressSearchUrl(text), { signal: ctrl.signal })
    if (!r.ok) return null
    return parseAddressResults(await r.json())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Up to five NSW addresses starting with the text: [] when none match, null when the lookup failed.
 * A failed try is retried once, as a hung request usually answers straight away when sent again. Never throws.
 */
export async function searchAddresses(
  text: string,
  fetchFn: typeof fetch = fetch,
  tryTimeoutMs = TRY_TIMEOUT_MS,
): Promise<AddressHit[] | null> {
  return (await tryAddresses(text, fetchFn, tryTimeoutMs)) ?? (await tryAddresses(text, fetchFn, tryTimeoutMs))
}

// NSW suburbs by name, for the alert suburb picker.
// NSW Spatial Services administrative boundaries: layer 2 is Suburb. It allows query and CORS.
import { titleCaseSuburb } from "./suburb-at.ts"

const SUBURB_LAYER =
  "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Administrative_Boundaries_Theme/FeatureServer/2/query"
const REQUEST_TIMEOUT_MS = 8000
/** The layer's suburbname field is 40 characters. */
const MAX_LENGTH = 40

export interface SuburbPick {
  /** "Dulwich Hill" */
  name: string
  /** 2203, or null when the layer has none. */
  postcode: number | null
}

/** Typed text as the start of an uppercase suburb name, safe inside a SQL string literal; "" when nothing usable is left. */
export function normaliseSuburbQuery(text: string): string {
  return text
    .normalize("NFC")
    .toUpperCase()
    .replace(/[^\p{L} '-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LENGTH)
    .trimEnd()
    .replace(/'/g, "''")
}

export function suburbSearchUrl(text: string, limit = 8): string {
  const p = new URLSearchParams({
    where: `suburbname LIKE '${normaliseSuburbQuery(text)}%'`,
    outFields: "suburbname,postcode",
    returnGeometry: "false",
    orderByFields: "suburbname",
    returnDistinctValues: "true",
    resultRecordCount: String(limit),
    f: "json",
  })
  return `${SUBURB_LAYER}?${p}`
}

/** Suburbs in a query reply, deduplicated; null when the reply is an ArcGIS error (sent as HTTP 200) or has no features list. */
export function parseSuburbResults(body: unknown): SuburbPick[] | null {
  const features = (body as { features?: unknown } | null)?.features
  if (!Array.isArray(features)) return null
  const out: SuburbPick[] = []
  for (const f of features) {
    const a = (f as { attributes?: { suburbname?: unknown; postcode?: unknown } } | null)?.attributes
    if (typeof a?.suburbname !== "string" || !a.suburbname.trim()) continue
    const pick: SuburbPick = {
      name: titleCaseSuburb(a.suburbname.trim()),
      postcode: typeof a.postcode === "number" && Number.isFinite(a.postcode) ? a.postcode : null,
    }
    if (!out.some((p) => sameSuburb(p, pick))) out.push(pick)
  }
  return out
}

export function sameSuburb(a: SuburbPick, b: SuburbPick): boolean {
  return a.name.toLowerCase() === b.name.toLowerCase() && a.postcode === b.postcode
}

/** "Dulwich Hill 2203", or just the name without a postcode. */
export function suburbLabel(s: SuburbPick): string {
  return s.postcode == null ? s.name : `${s.name} ${s.postcode}`
}

/** NSW suburbs starting with the text: [] when none match or the text is empty, null when the lookup failed. Never throws. */
export async function searchSuburbs(
  text: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<SuburbPick[] | null> {
  if (!normaliseSuburbQuery(text)) return []
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetchFn(suburbSearchUrl(text), { signal: ctrl.signal })
    if (!r.ok) return null
    return parseSuburbResults(await r.json())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

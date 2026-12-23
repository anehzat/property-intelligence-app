// The NSW suburb under a map point, for "Search this area".
// NSW Spatial Services administrative boundaries: layer 2 is Suburb. It allows query and CORS.
const SUBURB_LAYER =
  "https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Administrative_Boundaries_Theme/FeatureServer/2/query"
const REQUEST_TIMEOUT_MS = 8000

export function suburbAtUrl(lat: number, lng: number): string {
  const p = new URLSearchParams({
    geometry: `${lng},${lat}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: "suburbname",
    returnGeometry: "false",
    f: "json",
  })
  return `${SUBURB_LAYER}?${p}`
}

/** "DULWICH HILL" → "Dulwich Hill", "O'CONNELL" → "O'Connell". */
export function titleCaseSuburb(name: string): string {
  return name.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase())
}

/**
 * The suburb as a Cotality query ("Glebe NSW"), or null for no match or an ArcGIS error.
 * The state is added because a bare name matches the first locality anywhere (Cawdor → Cawdor QLD).
 */
export function parseSuburbAt(body: unknown): string | null {
  const name = (body as { features?: { attributes?: { suburbname?: unknown } }[] } | null)?.features?.[0]
    ?.attributes?.suburbname
  return typeof name === "string" && name.trim() ? `${titleCaseSuburb(name.trim())} NSW` : null
}

/** The suburb at a point, or null when there is none or the lookup fails. Never throws. */
export async function suburbAt(
  lat: number,
  lng: number,
  fetchFn: typeof fetch = fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<string | null> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetchFn(suburbAtUrl(lat, lng), { signal: ctrl.signal })
    if (!r.ok) return null
    return parseSuburbAt(await r.json())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

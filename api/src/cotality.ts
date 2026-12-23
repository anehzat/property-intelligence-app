import type { ListingsQuery } from "./types.ts"

export class CotalityError extends Error {
  status: number
  /** True when the failing call used a per-user RP Data token. */
  userToken: boolean
  constructor(status: number, message: string, userToken = false) {
    super(message)
    this.name = "CotalityError"
    this.status = status
    this.userToken = userToken
  }
}

export interface Creds {
  clientId: string
  clientSecret: string
  baseUrl: string
}

export interface CotalityClient {
  /** The first locality Cotality suggests for free text, with its name, e.g. "Glebe NSW 2037". */
  suggestLocality(query: string, userToken?: string): Promise<Locality>
  searchForSale(localityId: number, q: ListingsQuery, userToken?: string): Promise<unknown>
  saleCampaign(propertyId: number, userToken?: string): Promise<unknown>
  /** Every property in a locality matching the filters, for sale or not. */
  searchAll(localityId: number, q: ListingsQuery, userToken?: string): Promise<unknown>
  /** Recorded sales of one property. */
  salesHistory(propertyId: number, userToken?: string): Promise<unknown>
  /** Cotality Content Services (disclaimers, copyright). Always the application token. */
  legalContent(category: "copyrights" | "disclaimers", key: string): Promise<unknown>
}

export interface Locality {
  localityId: number
  name: string
}

const REFRESH_MARGIN_MS = 5 * 60_000

function filterParams(q: ListingsQuery, extra: Record<string, string> = {}): URLSearchParams {
  const params = new URLSearchParams({ ...extra, size: "20", page: String(q.page) })
  if (q.types.length) params.set("pTypes", q.types.join(","))
  if (q.minLandArea > 0) params.set("landArea", `${q.minLandArea}-`)
  return params
}

/** Properties currently for sale in a locality. */
export function searchPath(localityId: number, q: ListingsQuery): string {
  return `/search/au/property/locality/${localityId}/otmForSale?${filterParams(q, { activeCampaign: "true" })}`
}

/** Every property in a locality, for sale or not. */
export function allPropertiesPath(localityId: number, q: ListingsQuery): string {
  return `/search/au/property/locality/${localityId}?${filterParams(q)}`
}

export function createCotality(
  loadCreds: () => Promise<Creds>,
  fetchFn: typeof fetch = fetch,
  now: () => number = Date.now,
): CotalityClient {
  let creds: Creds | null = null
  let token: { value: string; expiresAt: number } | null = null
  const localities = new Map<string, Locality>()

  async function getCreds() {
    creds ??= await loadCreds()
    return creds
  }

  async function getToken(force = false): Promise<string> {
    if (!force && token && now() < token.expiresAt - REFRESH_MARGIN_MS) return token.value
    const c = await getCreds()
    const basic = Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")
    const r = await fetchFn(`${c.baseUrl}/access/as/token.oauth2?grant_type=client_credentials`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Length": "0" },
    })
    if (r.status === 429) throw new CotalityError(429, "Cotality token quota exceeded")
    // OAuth rejects bad credentials with 400 or 401; anything else is an outage, not an auth failure.
    if (r.status === 400 || r.status === 401) throw new CotalityError(401, "Cotality token request failed")
    if (!r.ok) throw new CotalityError(r.status, `Cotality token endpoint responded ${r.status}`)
    const j = (await r.json()) as { access_token?: string; expires_in?: number }
    if (!j.access_token) throw new CotalityError(401, "Cotality token missing")
    token = { value: j.access_token, expiresAt: now() + (j.expires_in ?? 0) * 1000 }
    return token.value
  }

  async function get(path: string, userToken?: string): Promise<unknown> {
    const c = await getCreds()
    if (userToken !== undefined) {
      const r = await fetchFn(c.baseUrl + path, {
        headers: { Authorization: `Bearer ${userToken}`, accept: "application/json" },
      })
      if (r.status === 401) throw new CotalityError(401, "user token rejected", true)
      if (r.status === 404) return null
      if (!r.ok) throw new CotalityError(r.status, `Cotality responded ${r.status}`, true)
      return r.json()
    }
    const call = async (force: boolean) =>
      fetchFn(c.baseUrl + path, {
        headers: { Authorization: `Bearer ${await getToken(force)}`, accept: "application/json" },
      })
    let r = await call(false)
    if (r.status === 401) r = await call(true)
    if (r.status === 404) return null
    if (!r.ok) throw new CotalityError(r.status, `Cotality responded ${r.status}`)
    return r.json()
  }

  return {
    async suggestLocality(query, userToken) {
      const key = query.toLowerCase()
      const cached = localities.get(key)
      if (cached !== undefined) return cached
      const body = (await get(
        `/property/au/v2/suggest.json?q=${encodeURIComponent(query)}&suggestionTypes=locality`,
        userToken,
      )) as { suggestions?: { suggestionType?: string; localityId?: unknown; suggestion?: unknown }[] } | null
      const hit = body?.suggestions?.find(
        (s) => s.suggestionType === "locality" && typeof s.localityId === "number",
      )
      if (!hit) throw new CotalityError(404, "Locality not found")
      const locality = {
        localityId: hit.localityId as number,
        name: typeof hit.suggestion === "string" && hit.suggestion.trim() ? hit.suggestion.trim() : query,
      }
      localities.set(key, locality)
      return locality
    },
    searchForSale(localityId, q, userToken) {
      return get(searchPath(localityId, q), userToken)
    },
    saleCampaign(propertyId, userToken) {
      return get(`/property-details/au/properties/${propertyId}/otm/campaign/sales`, userToken)
    },
    searchAll(localityId, q, userToken) {
      return get(allPropertiesPath(localityId, q), userToken)
    },
    salesHistory(propertyId, userToken) {
      return get(`/property-details/au/properties/${propertyId}/sales`, userToken)
    },
    legalContent(category, key) {
      return get(`/content/legal/${category}/${encodeURIComponent(key)}`)
    },
  }
}

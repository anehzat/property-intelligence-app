import type { ListingsQuery } from "./types.ts"
import type { SilentTarget } from "./rpdata-silent.ts"

export const LIVE_TYPES = ["HOUSE", "UNIT", "LAND"] as const

export class BadRequest extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BadRequest"
  }
}

function intParam(v: string | undefined, name: string, max: number): number {
  if (v === undefined || v === "") return 0
  if (!/^\d+$/.test(v) || Number(v) > max) {
    throw new BadRequest(`${name} must be a whole number from 0 to ${max}`)
  }
  return Number(v)
}

export function parseListingsQuery(q: Record<string, string | undefined>): ListingsQuery {
  // Any suburb text goes to Cotality's suggest service as typed; only its shape is checked here.
  const suburb = (q.suburb ?? "").trim().replace(/\s+/g, " ")
  if (suburb.length < 2 || suburb.length > 60 || !/^[\p{L}\d][\p{L}\d '.,-]*$/u.test(suburb)) {
    throw new BadRequest("suburb must be 2 to 60 letters, digits, spaces or ' . , -")
  }

  const types = (q.types ?? "")
    .split(",")
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean)
  if (types.some((t) => !(LIVE_TYPES as readonly string[]).includes(t))) {
    throw new BadRequest(`types must be from: ${LIVE_TYPES.join(", ")}`)
  }

  const market = q.market === undefined || q.market === "" ? "on" : q.market
  if (market !== "on" && market !== "off") throw new BadRequest("market must be on or off")

  return {
    suburb,
    types,
    minLandArea: intParam(q.minLandArea, "minLandArea", 100_000),
    page: intParam(q.page, "page", 500),
    market,
  }
}

export function parsePropertyId(v: string | undefined): number {
  if (!v || !/^\d{1,12}$/.test(v)) throw new BadRequest("id must be a numeric Cotality property id")
  return Number(v)
}

/** Parses the POST /rpdata/connect body. The redirect URI is rebuilt from an allowlisted origin. */
export function parseConnectBody(
  body: string | undefined,
  redirectOrigins: string[],
  isBase64 = false,
): { code: string; redirectUri: string } {
  let parsed: unknown
  try {
    const text = body && isBase64 ? Buffer.from(body, "base64").toString("utf8") : (body ?? "")
    parsed = JSON.parse(text)
  } catch {
    throw new BadRequest("Request body must be JSON")
  }
  const { code, redirectUri } = (parsed ?? {}) as { code?: unknown; redirectUri?: unknown }
  if (typeof code !== "string" || !code.trim() || code.length > 2048) throw new BadRequest("code is required")
  if (typeof redirectUri !== "string") throw new BadRequest("redirectUri is required")
  const origin = redirectOrigins.find((o) => redirectUri === `${o}/auth/rpdata/callback/`)
  if (!origin) throw new BadRequest("redirectUri is not allowed")
  return { code, redirectUri }
}

/** Parses GET /rpdata/silent-login: the RP Data dashboard, or one property's page. */
export function parseSilentTarget(q: Record<string, string | undefined>): SilentTarget {
  if (q.page === "dashboard" || q.page === undefined) return { page: "dashboard" }
  if (q.page === "property") return { page: "property", propertyId: parsePropertyId(q.propertyId) }
  throw new BadRequest("page must be dashboard or property")
}

import { CotalityError, type CotalityClient } from "./cotality.ts"
import { mapCampaign, mapSales, mapSearch, parseLocality } from "./map.ts"
import { createActiveIds, offMarketPage, type ActiveIds } from "./off-market.ts"
import type { ListingsQuery } from "./types.ts"
import type { LegalSection } from "./legal.ts"
import {
  BadRequest,
  parseConnectBody,
  parseListingsQuery,
  parsePropertyId,
  parseSilentTarget,
} from "./params.ts"
import { silentLoginUrl, type SilentCreds } from "./rpdata-silent.ts"
import { RpDataError, type TokenManager } from "./rpdata-tokens.ts"
import type { PrefsStore } from "./alerts-store.ts"
import { emptyPrefs, mergeSent, parsePrefs, PrefsError } from "../../lib/alert-prefs.ts"

export interface RouteEvent {
  routeKey: string
  body?: string
  isBase64Encoded?: boolean
  queryStringParameters?: Record<string, string | undefined>
  pathParameters?: Record<string, string | undefined>
  requestContext?: {
    requestId?: string
    authorizer?: { jwt?: { claims?: Record<string, unknown> } }
  }
}

export interface RouteDeps {
  client: CotalityClient
  tokens: TokenManager
  dataAuth: "client" | "user"
  /** Staff (verified Cognito emails) who may skip the RP Data step and use client credentials with ?auth=client. */
  skipEmails?: string[]
  redirectOrigins: string[]
  /** Null until Cotality has issued the silent login API key and secret. */
  silent: SilentCreds | null
  /** Cotality disclaimers for the data NEXT shows; never fails (falls back to a stored copy). */
  legal: () => Promise<LegalSection[]>
  /** For-sale ids per search, cached; pass one per Lambda instance so the cache outlives a request. */
  activeIds?: (localityId: number, q: ListingsQuery, token?: string) => Promise<ActiveIds>
  /** Each user's alert settings; /alerts answers 503 without it. */
  prefs?: PrefsStore
  now?: () => Date
}

/** Alert settings are a few kilobytes; anything near this is not from the app. */
const MAX_PREFS_BODY = 64 * 1024

class Unauthorized extends Error {
  constructor() {
    super("Unauthorized")
    this.name = "Unauthorized"
  }
}

export interface RouteResult {
  statusCode: number
  headers: Record<string, string>
  body: string
}

const json = (statusCode: number, data: unknown): RouteResult => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(data),
})

function toError(e: unknown): [number, string] {
  if (e instanceof Unauthorized) return [401, e.message]
  if (e instanceof BadRequest || e instanceof PrefsError) return [400, e.message]
  if (e instanceof RpDataError) return [e.status, e.message]
  if (e instanceof CotalityError && e.status === 401 && e.userToken) {
    return [502, "Cotality rejected the RP Data token"]
  }
  if (e instanceof CotalityError && e.status === 403 && e.userToken) {
    return [403, "Your RP Data account doesn't have access to this Cotality data"]
  }
  if (e instanceof CotalityError && e.status === 401) return [502, "Cotality authentication failed"]
  if (e instanceof CotalityError && e.status === 429) return [503, "Cotality quota exceeded, try later"]
  return [502, "Cotality unavailable"]
}

export async function route(
  event: RouteEvent,
  deps: RouteDeps,
  log: (line: string) => void = console.log,
): Promise<RouteResult> {
  const { client, tokens } = deps
  const started = Date.now()
  let status = 500
  let errorName: string | undefined
  let errorCode: string | undefined
  try {
    const claims = event.requestContext?.authorizer?.jwt?.claims ?? {}
    const sub = claims.sub
    const userId = typeof sub === "string" && sub ? sub : undefined
    // Only a verified email counts, so a user can't rename themselves onto the list.
    const verified = claims.email_verified === true || claims.email_verified === "true"
    const email = verified && typeof claims.email === "string" ? claims.email.toLowerCase() : undefined
    const canSkip = !!userId && !!email && (deps.skipEmails ?? []).includes(email)
    const requireUser = () => {
      if (!userId) throw new Unauthorized()
      return userId
    }
    // A whitelisted user who skipped the RP Data step asks for the shared client credentials with ?auth=client.
    const clientAuth = deps.dataAuth === "client" || (canSkip && event.queryStringParameters?.auth === "client")
    /** The user's Cotality token in "user" mode; undefined with client credentials. */
    const dataToken = async () => (clientAuth ? undefined : tokens.accessToken(requireUser()))

    if (event.routeKey === "GET /rpdata/status") {
      status = 200
      return json(status, { ...(await tokens.status(requireUser())), silentLogin: deps.silent !== null, canSkip })
    }
    if (event.routeKey === "GET /rpdata/silent-login") {
      const id = requireUser()
      const target = parseSilentTarget(event.queryStringParameters ?? {})
      if (!deps.silent) throw new RpDataError(503, "RPDATA_SILENT_UNAVAILABLE", "RP Data silent login isn't set up yet")
      const url = silentLoginUrl(deps.silent, await tokens.accessToken(id), target, (deps.now ?? (() => new Date()))())
      status = 200
      // Carries a live token: never cache it.
      return { ...json(status, { url }), headers: { "content-type": "application/json", "cache-control": "no-store" } }
    }
    if (event.routeKey === "GET /alerts" || event.routeKey === "PUT /alerts") {
      const id = requireUser()
      if (!deps.prefs) {
        status = 503
        return json(status, { error: "Alerts aren't set up yet" })
      }
      const stored = await deps.prefs.get(id)
      if (event.routeKey === "GET /alerts") {
        status = 200
        return json(status, stored?.prefs ?? emptyPrefs)
      }
      const text = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString("utf8") : (event.body ?? "")
      if (text.length > MAX_PREFS_BODY) throw new BadRequest("Alert settings are too large")
      let body: unknown
      try {
        body = JSON.parse(text)
      } catch {
        throw new BadRequest("Body must be JSON")
      }
      const prefs = mergeSent(parsePrefs(body), stored?.prefs ?? null)
      const name = typeof claims.name === "string" && claims.name.trim() ? claims.name.trim().slice(0, 100) : null
      await deps.prefs.put({ userId: id, email: email ?? null, name, prefs, updatedAt: (deps.now ?? (() => new Date()))().getTime() })
      status = 200
      return json(status, prefs)
    }
    if (event.routeKey === "GET /legal/disclaimers") {
      status = 200
      return json(status, { sections: await deps.legal() })
    }
    if (event.routeKey === "POST /rpdata/connect") {
      const id = requireUser()
      const { code, redirectUri } = parseConnectBody(event.body, deps.redirectOrigins, event.isBase64Encoded)
      status = 200
      return json(status, await tokens.connect(id, code, redirectUri))
    }
    if (event.routeKey === "DELETE /rpdata/connection") {
      await tokens.disconnect(requireUser())
      status = 204
      return { statusCode: status, headers: {}, body: "" }
    }
    if (event.routeKey === "GET /listings") {
      const q = parseListingsQuery(event.queryStringParameters ?? {})
      const token = await dataToken()
      let locality
      try {
        locality = await client.suggestLocality(q.suburb, token)
      } catch (e) {
        if (e instanceof CotalityError && e.status === 404) {
          status = 404
          return json(status, { error: `Cotality has no suburb matching "${q.suburb}"` })
        }
        throw e
      }
      const place = parseLocality(locality.name)
      if (q.market === "off") {
        const activeIds = deps.activeIds ?? createActiveIds(client)
        const [all, active] = await Promise.all([
          client.searchAll(locality.localityId, q, token),
          activeIds(locality.localityId, q, token),
        ])
        status = 200
        return json(status, offMarketPage(all, active, place, q.page))
      }
      const body = await client.searchForSale(locality.localityId, q, token)
      status = 200
      return json(status, mapSearch(body, place, q.page))
    }
    if (event.routeKey === "GET /listings/{id}/sales") {
      const id = parsePropertyId(event.pathParameters?.id)
      status = 200
      return json(status, mapSales(await client.salesHistory(id, await dataToken())))
    }
    if (event.routeKey === "GET /listings/{id}/campaign") {
      const id = parsePropertyId(event.pathParameters?.id)
      const campaign = mapCampaign(await client.saleCampaign(id, await dataToken()))
      status = campaign ? 200 : 404
      return json(status, campaign ?? { error: "No active sale campaign" })
    }
    status = 404
    return json(status, { error: "Not found" })
  } catch (e) {
    const [s, message] = toError(e)
    status = s
    errorName = e instanceof Error ? e.name : "Unknown"
    if (e instanceof RpDataError) {
      errorCode = e.code
      return json(status, { error: message, code: e.code })
    }
    return json(status, { error: message })
  } finally {
    log(
      JSON.stringify({
        requestId: event.requestContext?.requestId,
        route: event.routeKey,
        status,
        error: errorName,
        code: errorCode,
        ms: Date.now() - started,
      }),
    )
  }
}

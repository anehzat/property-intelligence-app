// One listing through the same checks as the app's "What you can build": LMR/TOD area, frontage, NSW site checks,
// then Pattern Book fits limited to designs with 3+ bedroom homes.
import { fetchFrontage } from "../../../lib/frontage.ts"
import {
  buildablePatterns,
  formatRange,
  offersThreeBed,
  threeBedLabel,
  type Variant,
} from "../../../lib/pattern-book.ts"
import { fetchPlanningArea, type PlanningArea } from "../../../lib/planning-area.ts"
import { fetchSiteChecks, verdict, type SiteChecks } from "../../../lib/site-checks.ts"
import { pngCentreAlpha } from "../png.ts"
import type { LiveListing } from "../types.ts"

export interface EvalDeps {
  area(lat: number, lng: number): Promise<PlanningArea>
  frontage(lat: number, lng: number): Promise<number | null>
  checks(lat: number, lng: number): Promise<SiteChecks>
}

export interface DesignLine {
  /** Pattern Book id, e.g. "terraces-01". */
  id: string
  name: string
  variant: Variant
  /** In `designs`, the 3+ part of the design's range, e.g. "3-4"; in `fits`, the whole range. */
  bedrooms: string
  dwellings: string
  url: string
}

export interface Evaluation {
  listing: LiveListing
  area: PlanningArea
  frontage: number | null
  /** Designs that fit with nothing in the way and offer 3+ bedroom homes (the team digest). */
  designs: DesignLine[]
  /** Every design that fits with nothing in the way, whatever its bedrooms (user alerts filter these). */
  fits: DesignLine[]
  /** Affected land restrictions and checks that could not run, e.g. "Heritage", "Frontage not checked". */
  flags: string[]
  /** Zoning could not be read, so whether a design is allowed is unknown. */
  checksFailed: boolean
  qualifies: boolean
  /** Has a land size and isn't strata, but zoning or LMR/TOD couldn't be read, so whether it qualifies is unknown. */
  unchecked: boolean
}

/** "5/27 William St" or "Unit 4 10 King St": one unit of a strata scheme, whose land size is the whole scheme's lot. */
export function isStrataUnit(address: string): boolean {
  return /^\s*\d+[a-z]?\s*\//i.test(address) || /^\s*(unit|apartment|apt|villa|townhouse|flat|suite)\b/i.test(address)
}

export async function evaluateListing(l: LiveListing, deps: EvalDeps): Promise<Evaluation> {
  const [area, frontage, checks] = await Promise.all([
    deps.area(l.lat, l.lng).catch((): PlanningArea => "unknown"),
    deps.frontage(l.lat, l.lng).catch(() => null),
    deps.checks(l.lat, l.lng).catch(() => null),
  ])
  const zoning = checks?.controls.zoning ?? null
  const checksFailed = zoning === null
  const flags: string[] = []
  if (checks) {
    flags.push(...verdict(checks.restrictions).affected.map((r) => r.label))
    // A failed restriction query must not read as "clear". Easement always needs a title search, so it's left out.
    flags.push(
      ...checks.restrictions.filter((r) => r.status === "unknown" && r.key !== "easement").map((r) => `${r.label} not checked`),
    )
  }
  if (checksFailed) flags.push("Zoning not checked")
  if (area === "unknown") flags.push("LMR/TOD not checked")
  if (frontage === null) flags.push("Frontage not checked")
  const strata = isStrataUnit(l.address)
  if (strata) flags.push("Strata unit")

  const clear = checksFailed || strata
    ? []
    : buildablePatterns({ landSize: l.landSize, frontage }, area, zoning).filter((f) => f.caveat === null)
  const line = (f: (typeof clear)[number], bedrooms: string): DesignLine => ({
    id: f.pattern.id,
    name: f.pattern.name,
    variant: f.variant,
    bedrooms,
    dwellings: formatRange(f.dwellings),
    url: f.pattern.url,
  })
  const fits = clear.map((f) => line(f, f.pattern.bedrooms))
  const designs = clear.filter((f) => offersThreeBed(f.pattern)).map((f) => line(f, threeBedLabel(f.pattern)!))
  const qualifies = designs.length > 0
  const hasLand = l.landSize !== null && l.landSize > 0
  const unchecked = !qualifies && hasLand && !strata && (checksFailed || area === "unknown")
  return { listing: l, area, frontage, designs, fits, flags, checksFailed, qualifies, unchecked }
}

/** Runs `fn` over `items`, at most `limit` at once, results in input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

// NSW returns 403 to HeadlessChrome and bare server user agents.
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

/** The real NSW lookups, with a normal browser user agent on every request. */
export function nodeEvalDeps(fetchFn: typeof fetch = fetch): EvalDeps {
  const withUa: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers)
    headers.set("User-Agent", UA)
    return fetchFn(input, { ...init, headers, signal: init?.signal ?? AbortSignal.timeout(15_000) })
  }
  return {
    area: (lat, lng) =>
      fetchPlanningArea(lat, lng, {
        fetchFn: withUa,
        centreAlpha: async (blob) => pngCentreAlpha(new Uint8Array(await blob.arrayBuffer())),
      }),
    frontage: async (lat, lng) => (await fetchFrontage(lat, lng, withUa)).frontage,
    checks: (lat, lng) => fetchSiteChecks(lat, lng, withUa),
  }
}

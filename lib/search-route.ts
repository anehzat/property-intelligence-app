import type { Suburb } from "./types"
import type { Filters } from "./search"
import { liveSuburbQuery } from "./live.ts"
import { parseSearch } from "./search.ts"

export type SearchRoute =
  | { kind: "live"; suburb: string; nearStationM: number }
  | { kind: "need-suburb" }
  | { kind: "demo"; patch: Partial<Filters> }
  | { kind: "ai" }
  | { kind: "none" }

/**
 * Where a search-bar query goes: the demo filters or the AI analyst when those are switched on and the
 * query fits them, otherwise Cotality, which looks the text up as a suburb.
 */
export function routeSearch(
  query: string,
  demoSuburbs: Suburb[],
  enabled: { demo: boolean; ai: boolean },
): SearchRoute {
  if (enabled.demo) {
    const patch = parseSearch(query, demoSuburbs)
    if (patch) return { kind: "demo", patch }
  }
  if (enabled.ai && /\b(find|show|ask|why|compare|explain|under|potential|growth)\b/i.test(query)) return { kind: "ai" }
  const parsed = parseLiveSearch(query)
  if (parsed.nearStationM > 0 && !parsed.suburb) return { kind: "need-suburb" }
  const suburb = parsed.suburb ? liveSuburbQuery(parsed.suburb) : null
  return suburb ? { kind: "live", suburb, nearStationM: parsed.nearStationM } : { kind: "none" }
}

export const NEED_SUBURB_MESSAGE = 'Add a suburb, e.g. "Blacktown near station".'

// Whole words only, Unicode-aware: \b doesn't treat "ầ" as a letter.
const word = (src: string) => new RegExp(`(?<![\\p{L}\\d])(?:${src})(?![\\p{L}\\d])`, "giu")
const STATION_PHRASE = word("(?:near|close to|around|walk to|gần|quanh|of|from|từ)\\s+(?:the\\s+)?(?:station|train|metro|rail|ga)")
const TOD_PHRASE = word("tod|transport[- ]oriented(?: development)?")
const RADIUS = word("(\\d+(?:\\.\\d+)?)\\s*(km|metres|meters|m)")
const FILLER = word("properties|property|houses|house|homes|for sale|in|of|from|with|within|nhà|bán|đất")

/**
 * Splits a live search into the suburb and a "near station" radius in metres (0 = no station intent).
 * "Blacktown near station" → 800 m, "Glebe TOD" → 400 m, "within 500m of station" → 500 m.
 * Filler words are only stripped when the search asks about stations, so plain suburb searches pass through untouched.
 */
export function parseLiveSearch(text: string): { suburb: string | null; nearStationM: number } {
  let q = text.normalize("NFC")
  const station = q.match(STATION_PHRASE) !== null
  const tod = q.match(TOD_PHRASE) !== null
  const tidy = (s: string) => s.replace(/\s+/g, " ").trim()
  if (!station && !tod) return { suburb: tidy(q) || null, nearStationM: 0 }

  let nearStationM = station ? 800 : 400
  const r = [...q.matchAll(RADIUS)][0]
  if (r) {
    const n = Number(r[1]) * (r[2].toLowerCase() === "km" ? 1000 : 1)
    if (n > 0) nearStationM = Math.round(n)
    q = q.replace(RADIUS, " ")
  }
  q = q.replace(STATION_PHRASE, " ").replace(TOD_PHRASE, " ").replace(FILLER, " ")
  return { suburb: tidy(q) || null, nearStationM }
}

/** Shown under the search bar when a query can't be a suburb. */
export function noMatchMessage(query: string): string {
  return `Can't search for "${query}". Type a suburb name, e.g. Glebe or Blacktown.`
}

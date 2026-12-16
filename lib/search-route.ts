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
const NEAR = "near|close to|around|walk to|walking distance to|gần|quanh|of|from|từ"
// "station", "train station", "railway station", "stations"; "ga", "nhà ga", "ga tàu", "trạm metro", "tàu"
const STATION_NOUN =
  "(?:(?:train|metro|railway|rail)\\s+)?(?:stations?|trains?|metro|railway|rail)" +
  "|(?:nhà\\s+)?ga(?:\\s+tàu)?|trạm(?:\\s+(?:metro|tàu))?|tàu"
const STATION_PHRASE = word(`(?:${NEAR})\\s+(?:the\\s+)?(?:${STATION_NOUN})`)
const TOD_PHRASE = word("tod|transport[- ]oriented(?: development)?")
// "1,000m", "1.5 km", "500 metres"; only counts when tied to station wording (see parseLiveSearch)
const RADIUS = word("(within\\s+)?(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s*(km|metres|meters|m)")
const RADIUS_TIED_AFTER = new RegExp(`^\\s+(?:${NEAR}|to)(?![\\p{L}\\d])`, "iu")
const FRONTAGE = word("(?:\\d+(?:\\.\\d+)?\\s*m\\s+)?frontage")
const FILLER = word("properties|property|houses|house|homes|for sale|in|of|from|with|within|nhà|bán|đất")
/** Below this a parsed radius is treated as a typo and the default is kept. */
const MIN_RADIUS_M = 100

/**
 * Splits a live search into the suburb and a "near station" radius in metres (0 = no station intent).
 * "Blacktown near station" → 800 m, "Glebe TOD" → 400 m, "within 500m of station" → 500 m.
 * Filler words are only stripped when the search asks about stations, so plain suburb searches pass through untouched.
 */
export function parseLiveSearch(text: string): { suburb: string | null; nearStationM: number } {
  let q = text.normalize("NFC")
  const station = q.match(STATION_PHRASE) !== null
  const tod = q.match(TOD_PHRASE) !== null
  const tidy = (s: string) =>
    s.replace(/\s+([,.;:])/g, "$1").replace(/\s+/g, " ").replace(/^[\s,.;:]+|[\s,.;:]+$/g, "")
  if (!station && !tod) return { suburb: tidy(q) || null, nearStationM: 0 }

  let nearStationM = station ? 800 : 400
  // A distance counts only after "within" or right before station wording, so "20m frontage" isn't a radius.
  for (const m of q.matchAll(RADIUS)) {
    const after = q.slice(m.index + m[0].length)
    if (!m[1] && !RADIUS_TIED_AFTER.test(after)) continue
    const n = Number(m[2].replace(/,/g, "")) * (m[3].toLowerCase() === "km" ? 1000 : 1)
    if (n >= MIN_RADIUS_M) nearStationM = Math.round(n)
    q = q.slice(0, m.index) + " " + after
    break
  }
  q = q.replace(STATION_PHRASE, " ").replace(TOD_PHRASE, " ").replace(FRONTAGE, " ").replace(FILLER, " ")
  return { suburb: tidy(q) || null, nearStationM }
}

/** Shown under the search bar when a query can't be a suburb. */
export function noMatchMessage(query: string): string {
  return `Can't search for "${query}". Type a suburb name, e.g. Glebe or Blacktown.`
}

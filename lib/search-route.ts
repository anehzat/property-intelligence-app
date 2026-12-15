import type { Suburb } from "./types"
import type { Filters } from "./search"
import { liveSuburbQuery } from "./live.ts"
import { parseSearch } from "./search.ts"

export type SearchRoute =
  | { kind: "live"; suburb: string }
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
  const suburb = liveSuburbQuery(query)
  return suburb ? { kind: "live", suburb } : { kind: "none" }
}

/** Shown under the search bar when a query can't be a suburb. */
export function noMatchMessage(query: string): string {
  return `Can't search for "${query}". Type a suburb name, e.g. Glebe or Blacktown.`
}

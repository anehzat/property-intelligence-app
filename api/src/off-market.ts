import type { CotalityClient } from "./cotality.ts"
import { mapSearch, type Place } from "./map.ts"
import type { ListingsQuery, ListingsResponse } from "./types.ts"

/** Active for-sale ids for one search, and Cotality's exact count of them. */
export interface ActiveIds {
  ids: Set<number>
  total: number
}

const MAX_PAGES = 10
const TTL_MS = 10 * 60_000

/**
 * Looks up which properties are for sale for a locality + filters, so they can be left out of the
 * off-market list. Reads at most 10 pages (200 ids) and caches each result for 10 minutes.
 */
export function createActiveIds(client: CotalityClient, now: () => number = Date.now) {
  const cache = new Map<string, { value: ActiveIds; at: number }>()
  return async (localityId: number, q: ListingsQuery, token?: string): Promise<ActiveIds> => {
    const key = `${localityId}|${q.types.join(",")}|${q.minLandArea}`
    const hit = cache.get(key)
    if (hit && now() - hit.at <= TTL_MS) return hit.value
    const ids = new Set<number>()
    let total = 0
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = (await client.searchForSale(localityId, { ...q, market: "on", page }, token)) as any
      const list: any[] = Array.isArray(body?._embedded?.propertySummaryList) ? body._embedded.propertySummaryList : []
      for (const x of list) {
        const id = x?.propertySummary?.id
        if (typeof id === "number") ids.add(id)
      }
      if (page === 0) total = typeof body?.page?.totalElements === "number" ? body.page.totalElements : 0
      const totalPages = typeof body?.page?.totalPages === "number" ? body.page.totalPages : 0
      if (page + 1 >= totalPages) break
    }
    const value = { ids, total }
    cache.set(key, { value, at: now() })
    return value
  }
}

/** One page of the all-properties search with the for-sale properties taken out. */
export function offMarketPage(body: unknown, active: ActiveIds, place: Place, page: number): ListingsResponse {
  const all = mapSearch(body, place, page, "off")
  return {
    ...all,
    total: Math.max(0, all.total - active.total),
    listings: all.listings.filter((l) => !active.ids.has(l.cotalityId)),
  }
}

// For-sale houses and land in each digest suburb, every page, from Cotality with the client credentials.
import type { CotalityClient } from "../cotality.ts"
import { mapSearch, parseLocality } from "../map.ts"
import type { ListingsQuery, LiveListing } from "../types.ts"

/** Cotality pages are 20 listings; 50 pages is far beyond any one suburb and stops a runaway loop. */
export const MAX_PAGES = 50

export interface SuburbResult {
  /** As configured, e.g. "Marrickville NSW 2204". */
  suburb: string
  /** Everything for sale in the suburb, all property types. */
  total: number
  /** For-sale houses and land, the lots a Pattern Book design could go on. */
  searched: LiveListing[]
  error: string | null
}

const query = (suburb: string, types: string[], page: number): ListingsQuery => ({
  suburb, types, minLandArea: 0, page, market: "on",
})

export async function collectSuburb(client: CotalityClient, suburb: string): Promise<SuburbResult> {
  try {
    const locality = await client.suggestLocality(suburb)
    const place = parseLocality(locality.name)
    // Suggest returns its best guess; a different suburb would silently fill the email with the wrong area.
    if (place.suburb.toLowerCase() !== parseLocality(suburb).suburb.toLowerCase()) {
      throw new Error(`Cotality matched "${suburb}" to "${locality.name}"`)
    }
    const all = mapSearch(await client.searchForSale(locality.localityId, query(suburb, [], 0)), place, 0)
    const byId = new Map<string, LiveListing>()
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = mapSearch(await client.searchForSale(locality.localityId, query(suburb, ["HOUSE", "LAND"], page)), place, page)
      for (const l of res.listings) if (!byId.has(l.id)) byId.set(l.id, l)
      if (page + 1 >= res.totalPages) break
    }
    return { suburb, total: all.total, searched: [...byId.values()], error: null }
  } catch (e) {
    return { suburb, total: 0, searched: [], error: e instanceof Error ? e.message : String(e) }
  }
}

/** One suburb at a time: Cotality calls stay sequential. A property is kept only under the first suburb that returns it. */
export async function collectAll(client: CotalityClient, suburbs: string[]): Promise<SuburbResult[]> {
  const out: SuburbResult[] = []
  const seen = new Set<string>()
  for (const s of suburbs) {
    const r = await collectSuburb(client, s)
    r.searched = r.searched.filter((l) => !seen.has(l.id))
    for (const l of r.searched) seen.add(l.id)
    out.push(r)
  }
  return out
}

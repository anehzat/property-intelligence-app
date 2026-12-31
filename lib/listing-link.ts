// Links from the digest and alert emails to one live listing: Discover opens it in the listing drawer.
// The link carries the Cotality listing id and the suburb query the email searched, since the API has no
// single-listing lookup: the app pages that suburb's for-sale houses and land until the id turns up.

export interface ListingLink {
  /** "cl-<Cotality property id>" */
  id: string
  /** The Cotality suburb query, e.g. "Marrickville NSW 2204". */
  suburb: string
}

/** Holds a link across the sign-in and RP Data pages, which redirect to "/" without the query. */
export const PENDING_LISTING_KEY = "n3x7.pendingListing"
/** The emails list houses and land only, so searching the same types keeps the pages few. */
export const LINK_TYPES = ["HOUSE", "LAND"]
/** 10 pages of 20 is more houses and land than any digest suburb has for sale. */
export const MAX_FIND_PAGES = 10

const ID = /^cl-\d{1,20}$/
const MAX_SUBURB = 100

export function listingLinkUrl(appUrl: string, link: ListingLink): string {
  const p = new URLSearchParams({ listing: link.id, suburb: link.suburb })
  return `${appUrl.replace(/\/+$/, "")}/?${p.toString().replace(/\+/g, "%20")}`
}

export function parseListingLink(search: string): ListingLink | null {
  const p = new URLSearchParams(search)
  const id = p.get("listing")?.trim() ?? ""
  const suburb = p.get("suburb")?.replace(/\s+/g, " ").trim() ?? ""
  if (!ID.test(id) || !suburb || suburb.length > MAX_SUBURB) return null
  return { id, suburb }
}

/** Pages through a search until the listing is found; null if it isn't for sale any more. */
export async function findListingPage<T extends { id: string }>(
  id: string,
  fetchPage: (page: number) => Promise<{ listings: T[]; totalPages: number }>,
  maxPages = MAX_FIND_PAGES,
): Promise<{ page: number; listing: T } | null> {
  for (let page = 0; page < maxPages; page++) {
    const res = await fetchPage(page)
    const listing = res.listings.find((l) => l.id === id)
    if (listing) return { page, listing }
    if (page + 1 >= res.totalPages) break
  }
  return null
}

import type { ListingsResponse, LiveCampaign, LiveListing, LiveSales } from "./types.ts"

// Cotality payloads are loosely typed; read them defensively.
type Json = any

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null

export function parsePrice(label: string | null): number | null {
  const m = label?.match(/^\s*\$\s?([\d,]+)\s*$/)
  return m ? Number(m[1].replace(/,/g, "")) : null
}

export function mapType(t: unknown): LiveListing["type"] {
  const v = typeof t === "string" ? t.toUpperCase() : ""
  if (v === "HOUSE") return "house"
  if (v === "UNIT" || v === "FLATS") return "apartment"
  return "development"
}

export interface Place {
  suburb: string
  state: string
}

/** Splits a Cotality locality suggestion such as "Glebe NSW 2037" into suburb and state. */
export function parseLocality(name: string): Place {
  const m = name.trim().match(/^(.+?)\s+(NSW|VIC|QLD|SA|WA|TAS|NT|ACT)(?:\s+\d{4})?$/)
  return m ? { suburb: m[1], state: m[2] } : { suburb: name.trim(), state: "" }
}

export function mapListing(raw: unknown, { suburb, state }: Place, market: "on" | "off" = "on"): LiveListing | null {
  const p: Json = (raw as Json)?.propertySummary
  const id = num(p?.id)
  const lat = num(p?.coordinate?.latitude)
  const lng = num(p?.coordinate?.longitude)
  if (id === null || lat === null || lng === null) return null
  const otm: Json = p.otmForSaleDetail ?? {}
  const priceLabel = str(otm.priceDescription)
  return {
    id: `cl-${id}`,
    cotalityId: id,
    address: str(p.address?.singleLineAddress) ?? "Address unavailable",
    suburb,
    state,
    lat,
    lng,
    type: mapType(p.propertyType),
    beds: num(p.attributes?.bedrooms),
    baths: num(p.attributes?.bathrooms),
    parking: num(p.attributes?.carSpaces),
    landSize: num(p.attributes?.landArea),
    priceLabel,
    price: parsePrice(priceLabel),
    method: str(otm.method),
    listedAt: str(otm.date),
    agentName: str(otm.agent),
    agency: str(otm.agency),
    image: str(p.propertyPhoto?.mediumPhotoUrl),
    market,
  }
}

export function mapSearch(body: unknown, place: Place, page: number, market: "on" | "off" = "on"): ListingsResponse {
  const b = body as Json
  const list: unknown[] = Array.isArray(b?._embedded?.propertySummaryList)
    ? b._embedded.propertySummaryList
    : []
  return {
    suburb: place.suburb,
    state: place.state,
    page,
    totalPages: num(b?.page?.totalPages) ?? 0,
    total: num(b?.page?.totalElements) ?? 0,
    listings: list
      .map((x) => mapListing(x, place, market))
      .filter((x): x is LiveListing => x !== null),
    market,
  }
}

export function mapCampaign(body: unknown): LiveCampaign | null {
  const campaigns: Json[] = (body as Json)?.forSalePropertyCampaign?.campaigns ?? []
  const c = Array.isArray(campaigns) ? campaigns.find((x) => x?.isActiveCampaign === true) : null
  if (!c) return null
  return {
    agentName: str(c.agent?.agent),
    agentPhone: str(c.agent?.phoneNumber),
    agency: str(c.agency?.companyName),
    agencyPhone: str(c.agency?.phoneNumber),
    priceLabel: str(c.priceDescription) ?? str(c.latestAdvertisementPrice),
    auctionDate: str(c.auctionDate),
    daysOnMarket: num(c.daysOnMarket),
  }
}

export function mapSales(body: unknown): LiveSales {
  const list: Json[] = (body as Json)?.saleList
  if (!Array.isArray(list)) return { sales: [] }
  const sales = list.map((s) => {
    const withheld = s?.isPriceWithheld === true
    const price = num(s?.price)
    return {
      date: str(s?.contractDate) ?? str(s?.settlementDate),
      price: withheld || !price ? null : price,
      priceWithheld: withheld,
      agency: str(s?.agencyName),
    }
  })
  // ISO dates sort as strings; undated sales go last.
  return { sales: sales.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")) }
}

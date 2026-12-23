export interface LiveListing {
  id: string
  cotalityId: number
  address: string
  suburb: string
  /** From Cotality's locality, e.g. "NSW"; empty if it couldn't be read. */
  state: string
  lat: number
  lng: number
  type: "house" | "apartment" | "development"
  beds: number | null
  baths: number | null
  parking: number | null
  landSize: number | null
  priceLabel: string | null
  price: number | null
  method: string | null
  listedAt: string | null
  agentName: string | null
  agency: string | null
  image: string | null
  /** "off": not for sale now; the sale fields and image are null. */
  market: "on" | "off"
}

export interface LiveCampaign {
  agentName: string | null
  agentPhone: string | null
  agency: string | null
  agencyPhone: string | null
  priceLabel: string | null
  auctionDate: string | null
  daysOnMarket: number | null
}

export interface ListingsResponse {
  /** Cotality's name for the suburb searched, e.g. "Glebe" for "glebe". */
  suburb: string
  state: string
  page: number
  totalPages: number
  total: number
  listings: LiveListing[]
  market: "on" | "off"
}

export interface LiveSale {
  /** Contract date, or settlement date when there is none. */
  date: string | null
  /** Null when withheld or unknown (Cotality sends 0). */
  price: number | null
  priceWithheld: boolean
  agency: string | null
}

export interface LiveSales {
  /** Newest first. */
  sales: LiveSale[]
}

export interface ListingsQuery {
  suburb: string
  types: string[]
  minLandArea: number
  page: number
  /** "on": for sale now. "off": every other property matching the filters. */
  market: "on" | "off"
}

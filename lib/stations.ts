import type { LiveListing } from "./types"
import { distanceMeters } from "./search.ts"
import { STATIONS } from "./stations-data.ts"

export { STATIONS }

export type Station = { name: string; distanceM: number }

/** Distances above this are left off listing cards (noise in regional areas). */
export const STATION_CARD_MAX_M = 3000
/** "Near station" filter choices in metres; 0 is Any. */
export const nearStationOptions = [0, 400, 800, 1200]

/** The closest station in a straight line, or null for missing (0/NaN) coordinates. */
export function nearestStation(
  lat: number,
  lng: number,
  list: [string, number, number][] = STATIONS,
): Station | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null
  let best: Station | null = null
  for (const [name, sLat, sLng] of list) {
    const d = distanceMeters([lat, lng], [sLat, sLng])
    if (!best || d < best.distanceM) best = { name, distanceM: d }
  }
  return best
}

/** Nearest NSW station for a live listing; null when the listing is known to be outside NSW. */
export function stationFor(l: Pick<LiveListing, "lat" | "lng" | "state">): Station | null {
  if (l.state && l.state !== "NSW") return null
  return nearestStation(l.lat, l.lng)
}

/** "650 m" under a kilometre (rounded to 10 m), otherwise "1.4 km". */
export function formatDistance(m: number): string {
  const tens = Math.round(m / 10) * 10
  return tens < 1000 ? `${tens} m` : `${(m / 1000).toFixed(1)} km`
}

/**
 * Narrows a loaded page to listings within `maxM` of a station.
 * With a filter on, listings that have no station (outside NSW, bad coordinates) are hidden and counted.
 */
export function filterByStation<T extends Pick<LiveListing, "lat" | "lng" | "state">>(
  listings: T[],
  maxM: number,
): { visible: T[]; hiddenNoStation: number } {
  if (maxM <= 0) return { visible: listings, hiddenNoStation: 0 }
  const visible: T[] = []
  let hiddenNoStation = 0
  for (const l of listings) {
    const s = stationFor(l)
    if (!s) hiddenNoStation++
    else if (s.distanceM <= maxM) visible.push(l)
  }
  return { visible, hiddenNoStation }
}

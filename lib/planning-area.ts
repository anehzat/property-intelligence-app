import { buildExportUrl } from "./arcgis.ts"

// Whether a point is in an NSW LMR housing area or TOD area. The LMR MapServer has `query` and `identify` disabled,
// but its `export` image sends CORS headers, so we render a tiny image centred on the point and read the centre
// pixel: opaque means the layer covers it. This matches exactly what the map overlay shows.

export type PlanningArea = "lmr" | "tod" | "outside" | "unknown"

const HALF = 0.00002 // degrees, about 2 m
const SIZE = 5

/** A 5×5 px export of the given NSW layers, centred on the point. */
export function probeUrl(lat: number, lng: number, layerIds: number[]): string {
  return buildExportUrl({ west: lng - HALF, south: lat - HALF, east: lng + HALF, north: lat + HALF }, SIZE, SIZE, layerIds)
}

/** A hit wins even when the other probe failed; TOD beats LMR. */
export function classifyArea(lmr: boolean | null, tod: boolean | null): PlanningArea {
  if (tod) return "tod"
  if (lmr) return "lmr"
  if (lmr === null || tod === null) return "unknown"
  return "outside"
}

/** Demo listings carry hand-set flags. */
export function areaFromFlags(p: { lmr: boolean; tod: boolean }): PlanningArea {
  return p.tod ? "tod" : p.lmr ? "lmr" : "outside"
}

/** Alpha (0–255) of the centre pixel of a PNG. Browser only. */
async function browserCentreAlpha(blob: Blob): Promise<number> {
  const bmp = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(bmp.width, bmp.height)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("No 2D context")
  ctx.drawImage(bmp, 0, 0)
  return ctx.getImageData(Math.floor(bmp.width / 2), Math.floor(bmp.height / 2), 1, 1).data[3]
}

export async function fetchPlanningArea(
  lat: number,
  lng: number,
  deps: { fetchFn?: typeof fetch; centreAlpha?: (blob: Blob) => Promise<number> } = {},
): Promise<PlanningArea> {
  const fetchFn = deps.fetchFn ?? fetch
  const centreAlpha = deps.centreAlpha ?? browserCentreAlpha
  const probe = async (ids: number[]): Promise<boolean | null> => {
    try {
      const r = await fetchFn(probeUrl(lat, lng, ids))
      if (!r.ok) return null
      return (await centreAlpha(await r.blob())) > 0
    } catch {
      return null
    }
  }
  const [lmr, tod] = await Promise.all([probe([4]), probe([2, 3])])
  return classifyArea(lmr, tod)
}

const cache = new Map<string, PlanningArea>()

/** fetchPlanningArea, remembered per location for the session; `unknown` isn't cached so it can be retried. */
export async function planningAreaFor(lat: number, lng: number): Promise<PlanningArea> {
  const id = `${lat.toFixed(6)},${lng.toFixed(6)}`
  const hit = cache.get(id)
  if (hit) return hit
  const area = await fetchPlanningArea(lat, lng)
  if (area !== "unknown") cache.set(id, area)
  return area
}

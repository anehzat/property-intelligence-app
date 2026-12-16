import { hexToRgb, layerColors } from "./layer-colors.ts"

// NSW DPHI Low & Mid-Rise / TOD map service. Only `export` is enabled (no `query`).
export const LMR_MAPSERVER =
  "https://spatialportalarcgis.dpie.nsw.gov.au/sarcgis/rest/services/LMR/LMR/MapServer"

export interface BBox {
  west: number
  south: number
  east: number
  north: number
}

/** lmr → Indicative LMR Housing Area (4); tod → TOD Accelerated Rezoning (2) + TOD Area (3). */
export function planningLayerIds(on: { lmr: boolean; tod: boolean }): number[] {
  return [...(on.lmr ? [4] : []), ...(on.tod ? [2, 3] : [])]
}

type Rgba = [number, number, number, number]

const rgba = (hex: string, alpha: number): Rgba => [...hexToRgb(hex), alpha]

/** Our own fill per NSW layer, so LMR and TOD match the legend instead of the service's similar beige/pink. */
const layerSymbols: Record<number, { fill: Rgba; outline: Rgba | null }> = {
  4: { fill: rgba(layerColors.lmr, 255), outline: null }, // Indicative LMR Housing Area
  2: { fill: rgba(layerColors.tod, 255), outline: rgba(layerColors.tod, 255) }, // TOD Accelerated Rezoning
  3: { fill: rgba(layerColors.tod, 170), outline: rgba(layerColors.tod, 255) }, // TOD Area
}

/** ArcGIS `dynamicLayers` value: the requested layers redrawn with our colours. */
export function dynamicLayers(layerIds: number[]): string {
  return JSON.stringify(
    layerIds.map((id) => {
      const sym = layerSymbols[id]
      const source = { type: "mapLayer", mapLayerId: id }
      if (!sym) return { id, source }
      return {
        id,
        source,
        drawingInfo: {
          renderer: {
            type: "simple",
            symbol: {
              type: "esriSFS",
              style: "esriSFSSolid",
              color: sym.fill,
              outline: sym.outline && { type: "esriSLS", style: "esriSLSSolid", color: sym.outline, width: 1 },
            },
          },
        },
      }
    }),
  )
}

export function buildExportUrl(
  bbox: BBox,
  width: number,
  height: number,
  layerIds: number[],
): string {
  const params = new URLSearchParams({
    bbox: [bbox.west, bbox.south, bbox.east, bbox.north].join(","),
    bboxSR: "4326",
    imageSR: "3857",
    size: `${Math.round(width)},${Math.round(height)}`,
    format: "png32",
    transparent: "true",
    layers: `show:${layerIds.join(",")}`,
    dynamicLayers: dynamicLayers(layerIds),
    f: "image",
  })
  return `${LMR_MAPSERVER}/export?${params}`
}

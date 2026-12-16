// One colour per Intelligence Layer, spread around the colour wheel so they read apart on the
// dark basemap. Used by the layer panel, the map legend, the demo polygons and the NSW export.
export const layerColors = {
  listings: "#4aa8ff", // blue
  lmr: "#f59e0b", // amber
  tod: "#e879f9", // fuchsia
  development: "#2dd4bf", // teal
  constraints: "#f87171", // red (drawn dashed)
} as const

export type LayerColorId = keyof typeof layerColors

/** "#rrggbb" → [r, g, b] for ArcGIS symbols. */
export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) throw new Error(`Not a #rrggbb colour: ${hex}`)
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]
}

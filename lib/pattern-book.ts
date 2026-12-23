// Key metrics for every NSW Housing Pattern Book design, copied from the "Key metrics" panel on each
// pattern's page (planning.nsw.gov.au, checked 10 Nov 2026). Mid-rise figures are the range across each
// pattern's options. Lot minimums, max FSR and height per area come from each low-rise pattern's Revision A PDF
// ("LMR housing area" vs "Non-LMR housing area", checked 23 Dec 2026). Mid-rise PDFs give one set, and those
// patterns are permitted only in LMR and TOD housing areas.
// Pure, so tests can import it.

import type { PlanningArea } from "./planning-area.ts"

export interface Range {
  min: number
  max: number
}

export type PatternKind =
  | "semis"
  | "terraces"
  | "manor-homes"
  | "row-homes"
  | "small-lot-apartments"
  | "corner-lot-apartments"
  | "large-lot-apartments"

export interface PatternDesign {
  id: string
  name: string
  architect: string
  kind: PatternKind
  scale: "low-rise" | "mid-rise"
  url: string
  dwellings: Range
  bedrooms: string
  /** Low-rise only. */
  bathroomsPerDwelling?: Range
  /** Low-rise only. */
  parkingPerDwelling?: number
  /** Low-rise only, m². */
  floorAreaPerDwelling?: number
  /** Mid-rise only, m². */
  gfa?: Range
  /** Mid-rise only, percent NSA:GFA. */
  efficiency?: Range
  /** Mid-rise only. */
  parkingPerBuilding?: Range
  /** Lot minimums inside LMR/TOD housing areas and outside them. */
  minimums: { lmr: MinSet; outside: MinSet }
  /** Terraces only: the 2-dwelling dual-occupancy option. */
  dualOcc?: { lmr: MinSet; outside: MinSet }
  storeys: Range
  /** FSR as n:1. */
  fsr: Range
  livability: string
  /** Metres of fall, front to back. */
  siteGradient: Range
}

export interface MinSet {
  /** m². Mid-rise: the smallest option needs `min`, the largest `max`. Low-rise: by dwelling count. */
  lotArea: Range
  /** m. Same reading as lotArea. */
  lotWidth: Range
  /** m, for corner or rear-lane sites; shown, not applied. */
  cornerWidth?: number
  /** Max FSR for this area, e.g. "0.8:1". */
  fsr?: string
  /** Max building height for this area, e.g. "9 m". */
  height?: string
}

const r = (min: number, max = min): Range => ({ min, max })
const LMR_POLICY = "Per LMR policy"
/** A low-rise set; FSR and height default to the LMR policy's standards, as the PDFs say. */
const m = (area: number | Range, width: number, fsr = LMR_POLICY, height = LMR_POLICY): MinSet => ({
  lotArea: typeof area === "number" ? r(area) : area,
  lotWidth: r(width),
  fsr,
  height,
})
/** Mid-rise: one set for both. */
const both = (lotArea: Range, lotWidth: Range) => {
  const s: MinSet = { lotArea, lotWidth }
  return { lmr: s, outside: s }
}
const BASE = "https://www.planning.nsw.gov.au/government-architect-nsw/housing-design/nsw-housing-pattern-book/"

export const patterns: PatternDesign[] = [
  {
    id: "semis-01", name: "Semis 01", architect: "Anthony Gill Architects", kind: "semis", scale: "low-rise",
    url: BASE + "semis-01-by-anthony-gill-architects",
    dwellings: r(2), bedrooms: "3-4", bathroomsPerDwelling: r(1.5, 2.5), parkingPerDwelling: 0.5, floorAreaPerDwelling: 166,
    storeys: r(2), fsr: r(0.75), livability: "Silver", siteGradient: r(0, 1.4),
    minimums: { lmr: m(450, 12, "0.75:1"), outside: m(565, 15, "0.65:1", "8.5 m") },
  },
  {
    id: "semis-02", name: "Semis 02", architect: "Sibling Architecture", kind: "semis", scale: "low-rise",
    url: BASE + "semis-02-by-sibling-architecture",
    dwellings: r(2), bedrooms: "2-4", bathroomsPerDwelling: r(1.5, 2.5), parkingPerDwelling: 0.5, floorAreaPerDwelling: 120,
    storeys: r(2), fsr: r(0.6), livability: "Silver/Gold", siteGradient: r(0, 2),
    minimums: { lmr: m(450, 12), outside: m(650, 15, "0.65:1", "8.5 m") },
  },
  {
    id: "terraces-01", name: "Terraces 01", architect: "Carter Williamson", kind: "terraces", scale: "low-rise",
    url: BASE + "terraces-01-by-carter-williamson",
    dwellings: r(3), bedrooms: "3-4", bathroomsPerDwelling: r(2.5), parkingPerDwelling: 0.5, floorAreaPerDwelling: 130,
    storeys: r(2), fsr: r(0.79), livability: "Silver", siteGradient: r(0, 1.2),
    minimums: { lmr: m(500, 15, "0.9:1"), outside: m(610, 18, "0.8:1", "9 m") },
    dualOcc: { lmr: m(425, 12.5, "0.9:1"), outside: m(465, 13.7, "0.8:1", "9 m") },
  },
  {
    id: "terraces-02", name: "Terraces 02", architect: "Sam Crawford Architects", kind: "terraces", scale: "low-rise",
    url: BASE + "terraces-02-by-sam-crawford-architects",
    dwellings: r(3), bedrooms: "2-4", bathroomsPerDwelling: r(1.5, 2.5), parkingPerDwelling: 0.5, floorAreaPerDwelling: 110,
    storeys: r(2), fsr: r(0.69), livability: "Silver/Gold", siteGradient: r(0, 1.2),
    // Non-LMR lot size: the body text says 600 m², the table and diagram 610 m².
    minimums: { lmr: m(500, 18.5, "0.8:1"), outside: m(610, 21, "0.6:1", "9 m") },
    dualOcc: { lmr: m(380, 13, "0.8:1"), outside: m(415, 14.2, "0.6:1", "9 m") },
  },
  {
    id: "terraces-03", name: "Terraces 03", architect: "Officer Woods Architects", kind: "terraces", scale: "low-rise",
    url: BASE + "terraces-03-by-officer-woods-architects",
    dwellings: r(3), bedrooms: "2-5", bathroomsPerDwelling: r(1.5, 2.5), parkingPerDwelling: 0.5, floorAreaPerDwelling: 93,
    storeys: r(2), fsr: r(0.8), livability: "Silver/Gold", siteGradient: r(0, 1.4),
    minimums: { lmr: m(500, 17.1, "0.8:1"), outside: m(600, 21, "0.75:1", "9 m") },
    dualOcc: { lmr: m(295, 12.1, "0.8:1"), outside: m(320, 13.3, "0.75:1", "9 m") },
  },
  {
    id: "terraces-04", name: "Terraces 04", architect: "Other Architects x NMBW", kind: "terraces", scale: "low-rise",
    url: BASE + "terraces-04-by-other-architects-nmbw",
    dwellings: r(3), bedrooms: "2-5", bathroomsPerDwelling: r(2, 2.5), parkingPerDwelling: 0.5, floorAreaPerDwelling: 113,
    storeys: r(2), fsr: r(0.8), livability: "Silver/Gold", siteGradient: r(0, 3),
    minimums: { lmr: m(500, 16.8, "0.8:1"), outside: m(610, 21, "0.7:1", "9 m") },
    dualOcc: { lmr: m(340, 11.8, "0.8:1"), outside: m(380, 13, "0.7:1", "9 m") },
  },
  {
    id: "manor-homes-01", name: "Manor Homes 01", architect: "Studio Johnston", kind: "manor-homes", scale: "low-rise",
    url: BASE + "manor-homes-01-by-studio-johnston",
    dwellings: r(4), bedrooms: "1-3", bathroomsPerDwelling: r(1.5, 2), parkingPerDwelling: 0.5, floorAreaPerDwelling: 83,
    storeys: r(2), fsr: r(0.6), livability: "Silver", siteGradient: r(0, 2.5),
    minimums: { lmr: m(625, 15), outside: m(840, 18, "0.5:1", "8.5 m") },
  },
  {
    id: "row-homes-01", name: "Row Homes 01", architect: "SAHA", kind: "row-homes", scale: "low-rise",
    url: BASE + "row-homes-01-by-saha",
    dwellings: r(4), bedrooms: "2-3", bathroomsPerDwelling: r(1, 2), parkingPerDwelling: 0.5, floorAreaPerDwelling: 52,
    storeys: r(2), fsr: r(0.59), livability: "Silver/Gold", siteGradient: r(0, 2.7),
    // LMR: 360 m² for 3 dwellings, 425 m² for 4.
    minimums: { lmr: m(r(360, 425), 13), outside: { ...m(600, 15.2, "0.5:1", "8.5 m"), cornerWidth: 13 } },
  },
  {
    id: "small-lot-apartments-01", name: "Small Lot Apartments 01", architect: "Collins and Turner",
    kind: "small-lot-apartments", scale: "mid-rise", url: BASE + "small-lot-apartments-01-by-collins-and-turner",
    dwellings: r(7, 13), bedrooms: "Studio-4", gfa: r(441, 1350), efficiency: r(86, 97), parkingPerBuilding: r(4, 8),
    minimums: both(r(520, 904), r(13, 16.6)), storeys: r(3, 4), fsr: r(1.09, 1.49), livability: "Standard",
    siteGradient: r(0, 1),
  },
  {
    id: "small-lot-apartments-02", name: "Small Lot Apartments 02", architect: "Nguluway DesignInc",
    kind: "small-lot-apartments", scale: "mid-rise", url: BASE + "small-lot-apartments-02-by-nguluway-designinc",
    dwellings: r(6, 14), bedrooms: "1-3", gfa: r(642, 1238), efficiency: r(81, 89), parkingPerBuilding: r(5),
    minimums: both(r(571, 863), r(13.6, 16.6)), storeys: r(3, 4), fsr: r(0.92, 1.39), livability: "Standard",
    siteGradient: r(0, 1.66),
  },
  {
    id: "small-lot-apartments-03", name: "Small Lot Apartments 03", architect: "MHN Design Union",
    kind: "small-lot-apartments", scale: "mid-rise", url: BASE + "small-lot-apartments-03-by-mhn-design-union",
    dwellings: r(9, 24), bedrooms: "Studio-4", gfa: r(840, 3050), efficiency: r(73, 86), parkingPerBuilding: r(4, 10),
    minimums: both(r(640, 1287), r(16, 19.8)), storeys: r(4, 6), fsr: r(1.31, 2.38), livability: "Standard",
    siteGradient: r(0, 2.25),
  },
  {
    id: "small-lot-apartments-04", name: "Small Lot Apartments 04", architect: "Neeson Murcutt Neille",
    kind: "small-lot-apartments", scale: "mid-rise", url: BASE + "small-lot-apartments-04-by-neeson-murcutt-neille",
    dwellings: r(6, 21), bedrooms: "Studio-3", gfa: r(779, 1555), efficiency: r(72, 81), parkingPerBuilding: r(1, 7),
    minimums: both(r(600, 1028), r(16.5, 20.4)), storeys: r(4, 5), fsr: r(1.38, 1.79), livability: "Standard",
    siteGradient: r(0, 2),
  },
  {
    id: "corner-lot-apartments-01", name: "Corner Lot Apartments 01", architect: "Tonkin Zulaikha Greer",
    kind: "corner-lot-apartments", scale: "mid-rise", url: BASE + "corner-lot-apartments-01-by-tonkin-zulaikha-greer",
    dwellings: r(9, 21), bedrooms: "Studio-4", gfa: r(941, 2166), efficiency: r(91, 95), parkingPerBuilding: r(4, 18),
    minimums: both(r(525, 1050), r(15, 21)), storeys: r(4, 6), fsr: r(1.32, 2.66), livability: "Standard",
    siteGradient: r(0, 3.8),
  },
  {
    id: "corner-lot-apartments-02", name: "Corner Lot Apartments 02", architect: "Spacecraft Architects",
    kind: "corner-lot-apartments", scale: "mid-rise", url: BASE + "corner-lot-apartments-02-by-spacecraft-architects",
    dwellings: r(10, 24), bedrooms: "0-4", gfa: r(753, 2883), efficiency: r(93, 95), parkingPerBuilding: r(6, 11),
    minimums: both(r(614, 1287), r(17.9, 19.8)), storeys: r(4, 6), fsr: r(1.23, 2.52), livability: "Standard",
    siteGradient: r(0, 4),
  },
  {
    id: "large-lot-apartments-01", name: "Large Lot Apartments 01", architect: "Silvester Fuller",
    kind: "large-lot-apartments", scale: "mid-rise", url: BASE + "large-lot-apartments-01-by-silvester-fuller",
    dwellings: r(20, 40), bedrooms: "1-3", gfa: r(2148, 3555), efficiency: r(78, 83), parkingPerBuilding: r(13, 53),
    minimums: both(r(1610, 2338), r(49.1, 65.1)), storeys: r(4, 6), fsr: r(1.3, 2.1),
    livability: "Beyond minimum", siteGradient: r(0, 4),
  },
  {
    id: "large-lot-apartments-02", name: "Large Lot Apartments 02", architect: "Bennett and Trimble",
    kind: "large-lot-apartments", scale: "mid-rise", url: BASE + "large-lot-apartments-02-by-bennett-and-trimble",
    dwellings: r(24, 216), bedrooms: "0-3", gfa: r(2734, 18060), efficiency: r(79, 96), parkingPerBuilding: r(15, 100),
    minimums: both(r(2052, 12040), r(36, 172)), storeys: r(3, 6), fsr: r(0.76, 1.93),
    livability: "Standard and beyond minimum", siteGradient: r(0, 4),
  },
  {
    id: "large-lot-apartments-03", name: "Large Lot Apartments 03", architect: "Andrew Burges Architects",
    kind: "large-lot-apartments", scale: "mid-rise", url: BASE + "large-lot-apartments-03-by-andrew-burges-architects",
    // The page prints the FSR as "1.621-2.1:1"; 1.62:1 is the evident reading.
    dwellings: r(58, 140), bedrooms: "0-4", gfa: r(5803, 14162), efficiency: r(93, 94), parkingPerBuilding: r(30, 120),
    minimums: both(r(3551, 6566), r(67, 127.5)), storeys: r(4, 6), fsr: r(1.62, 2.1),
    livability: "Beyond minimum", siteGradient: r(0, 2),
  },
]

export interface Lot {
  /** m²; 0 or null when unknown. */
  landSize: number | null
  /** m; 0 or null when unknown. */
  frontage: number | null
}

export type Variant = "main" | "dual-occupancy"

export interface PatternFit {
  pattern: PatternDesign
  variant: Variant
  dwellings: Range
  /** The set the fit was checked against. */
  minimums: MinSet
  /** The lot also meets the largest option's minimums (mid-rise), so every option fits. */
  fitsLargest: boolean
  /** Frontage unknown, so only the lot area was checked. */
  widthUnchecked: boolean
  /** Why this design may not be allowed here; null when nothing stands in the way. */
  caveat: string | null
}

const known = (n: number | null) => (n !== null && n > 0 ? n : null)
const inside = (area: PlanningArea) => area === "lmr" || area === "tod"
const hasZone = (zoning: string[] | null, codes: string[]) =>
  zoning?.some((z) => codes.some((c) => z.startsWith(c))) ?? false

/** Unknown area counts as outside: the stricter minimums. */
export function minimumsFor(p: PatternDesign, area: PlanningArea): MinSet {
  return inside(area) ? p.minimums.lmr : p.minimums.outside
}

const NON_RESIDENTIAL = "Zoning may not permit housing"
/** Zoning is known, mapped, and has no residential (R1–R4) zone, e.g. E4 General Industrial. */
const nonResidential = (zoning: string[] | null) =>
  zoning !== null && zoning.length > 0 && !hasZone(zoning, ["R1", "R2", "R3", "R4"])

const MULTI_DWELLING: PatternKind[] = ["terraces", "row-homes", "manor-homes"]

/**
 * Why a design may not be allowed here. Unknown zoning counts as "not R3/R4, possibly R2", so we never overstate.
 * Mid-rise: Pattern Book apartments apply only in LMR and TOD housing areas, and in LMR only on R3/R4.
 * Terraces, row homes and manor homes outside LMR/TOD on R2 depend on the council LEP. Semis (dual occupancy) are
 * permitted in R2 across NSW.
 */
export function caveatFor(p: PatternDesign, area: PlanningArea, zoning: string[] | null): string | null {
  if (nonResidential(zoning)) return NON_RESIDENTIAL
  const r3r4 = hasZone(zoning, ["R3", "R4"])
  if (p.scale === "mid-rise") {
    if (!inside(area)) return "Only in LMR and TOD areas"
    if (area === "lmr" && !r3r4) return "Needs zoning that permits apartments (R3/R4)"
    return null
  }
  if (MULTI_DWELLING.includes(p.kind) && !inside(area) && (zoning === null || hasZone(zoning, ["R2"])) && !r3r4) {
    return "Only if the council LEP permits multi-dwelling housing"
  }
  return null
}

/**
 * Designs whose smallest option fits the lot on the area's minimum lot area and width. A terrace design's
 * dual-occupancy option is listed when the 3-terrace option doesn't fit or is dimmed. Undimmed first, then most
 * dwellings first.
 */
export function buildablePatterns(
  lot: Lot,
  area: PlanningArea,
  zoning: string[] | null,
  all: PatternDesign[] = patterns,
): PatternFit[] {
  const size = known(lot.landSize)
  if (size === null) return []
  const width = known(lot.frontage)
  const fits = (s: MinSet) => size >= s.lotArea.min && (width === null || width >= s.lotWidth.min)
  const out: PatternFit[] = []
  for (const p of all) {
    const set = minimumsFor(p, area)
    const main = fits(set)
    const caveat = caveatFor(p, area, zoning)
    if (main) {
      out.push({
        pattern: p, variant: "main", dwellings: p.dwellings, minimums: set, caveat, widthUnchecked: width === null,
        fitsLargest: size >= set.lotArea.max && (width === null || width >= set.lotWidth.max),
      })
    }
    const dual = p.dualOcc && (inside(area) ? p.dualOcc.lmr : p.dualOcc.outside)
    if (dual && (!main || caveat !== null) && fits(dual)) {
      out.push({
        pattern: p, variant: "dual-occupancy", dwellings: r(2), minimums: dual,
        caveat: nonResidential(zoning) ? NON_RESIDENTIAL : null,
        widthUnchecked: width === null, fitsLargest: false,
      })
    }
  }
  return out.sort(
    (a, b) =>
      Number(a.caveat !== null) - Number(b.caveat !== null) ||
      b.dwellings.max - a.dwellings.max ||
      a.pattern.name.localeCompare(b.pattern.name),
  )
}

/** Headline count: rows that fit with nothing in the way, and rows dimmed by a caveat. */
export function designsSummary(fits: PatternFit[], hasArea: boolean): string {
  if (!hasArea) return "Land size unknown"
  const open = fits.filter((f) => f.caveat === null).length
  const dimmed = fits.length - open
  const plural = (n: number) => `${n} design${n === 1 ? "" : "s"}`
  return (open ? `${plural(open)} fit` : "No design fits") + (dimmed ? ` · ${dimmed} may not be allowed` : "")
}

/** The smallest lot any design accepts in this area, for the "below the smallest minimum" message. */
export function smallestMinimums(area: PlanningArea): { area: number; width: number } {
  const sets = patterns.flatMap((p) => {
    const d = p.dualOcc && (inside(area) ? p.dualOcc.lmr : p.dualOcc.outside)
    return d ? [minimumsFor(p, area), d] : [minimumsFor(p, area)]
  })
  return {
    area: Math.min(...sets.map((s) => s.lotArea.min)),
    width: Math.min(...sets.map((s) => s.lotWidth.min)),
  }
}

export function formatRange(x: Range, unit = ""): string {
  const s = x.min === x.max ? `${x.min}` : `${x.min}–${x.max}`
  return unit ? `${s} ${unit}` : s
}

/** "2-4", "Studio-4", "0-3" or "3" as a range; Studio counts as 0 bedrooms. */
export function bedroomBounds(label: string): Range {
  const [a, b = a] = label.split("-").map((s) => (/^studio$/i.test(s.trim()) ? 0 : Number(s)))
  return r(a, b)
}

/** The design can be built with homes of 3 or more bedrooms. */
export function offersThreeBed(p: PatternDesign): boolean {
  return bedroomBounds(p.bedrooms).max >= 3
}

/** The 3+ bedroom part of the design's range, e.g. "2-4" → "3-4" and "1-3" → "3"; null when it has none. */
export function threeBedLabel(p: PatternDesign): string | null {
  const { max } = bedroomBounds(p.bedrooms)
  if (max < 3) return null
  return max === 3 ? "3" : `3-${max}`
}

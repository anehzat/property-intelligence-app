// The Pattern Book designs a user builds, chosen in Settings and used by their listing alerts.
// Pure, so tests can import it.
import type { PatternDesign, PatternKind } from "./pattern-book"
import { formatRange, patterns } from "./pattern-book.ts"

export const kindLabels: Record<PatternKind, string> = {
  semis: "Semis",
  terraces: "Terraces",
  "manor-homes": "Manor Homes",
  "row-homes": "Row Homes",
  "small-lot-apartments": "Small Lot Apartments",
  "corner-lot-apartments": "Corner Lot Apartments",
  "large-lot-apartments": "Large Lot Apartments",
}

export interface DesignGroup {
  kind: PatternKind
  label: string
  designs: PatternDesign[]
}

/** Designs grouped by kind, in Pattern Book order. */
export function designGroups(list: PatternDesign[] = patterns): DesignGroup[] {
  const groups: DesignGroup[] = []
  for (const p of list) {
    let g = groups.find((x) => x.kind === p.kind)
    if (!g) groups.push((g = { kind: p.kind, label: kindLabels[p.kind], designs: [] }))
    g.designs.push(p)
  }
  return groups
}

/** Stored ids with unknown ones and repeats dropped, in Pattern Book order; [] for anything but a list. */
export function normaliseDesignIds(stored: unknown, list: PatternDesign[] = patterns): string[] {
  if (!Array.isArray(stored)) return []
  const wanted = new Set(stored.filter((s): s is string => typeof s === "string"))
  return list.filter((p) => wanted.has(p.id)).map((p) => p.id)
}

/** Every design of the group is chosen, some are, or none. */
export function groupState(g: DesignGroup, ids: string[]): "all" | "some" | "none" {
  const n = g.designs.filter((d) => ids.includes(d.id)).length
  return n === 0 ? "none" : n === g.designs.length ? "all" : "some"
}

/** Selects every design of the group, or clears them all when every one is already selected. */
export function toggleGroup(g: DesignGroup, ids: string[], list: PatternDesign[] = patterns): string[] {
  const groupIds = g.designs.map((d) => d.id)
  const next = groupState(g, ids) === "all" ? ids.filter((id) => !groupIds.includes(id)) : [...ids, ...groupIds]
  return normaliseDesignIds(next, list)
}

export function toggleDesign(id: string, ids: string[], list: PatternDesign[] = patterns): string[] {
  return normaliseDesignIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id], list)
}

/**
 * The chosen designs as short names: a fully chosen kind reads as its label ("Terraces"), others by design name.
 * [] when nothing is chosen.
 */
export function designNames(ids: string[], list: PatternDesign[] = patterns): string[] {
  const out: string[] = []
  for (const g of designGroups(list)) {
    const state = groupState(g, ids)
    if (state === "all") out.push(g.label)
    else if (state === "some") out.push(...g.designs.filter((d) => ids.includes(d.id)).map((d) => d.name))
  }
  return out
}

/** "Terraces 01", "Terraces 01 or Semis", "Terraces, Semis 01 or 1 more"; "any design" when nothing is chosen. */
export function designPhrase(ids: string[], list: PatternDesign[] = patterns): string {
  const names = designNames(ids, list)
  if (names.length === 0) return "any design"
  if (names.length === 1) return names[0]
  if (names.length === 2) return `${names[0]} or ${names[1]}`
  return `${names[0]}, ${names[1]} or ${names.length - 2} more`
}

export interface DetailLine {
  label: string
  value: string
}

function minLine(s: { lotArea: { min: number; max: number }; lotWidth: { min: number; max: number } }): string {
  return `${formatRange(s.lotArea, "m²")}, ${formatRange(s.lotWidth, "m")} wide`
}

/** What the hover card shows for a design. */
export function designDetails(p: PatternDesign): DetailLine[] {
  const lines: DetailLine[] = [
    { label: "Architect", value: p.architect },
    { label: "Type", value: `${kindLabels[p.kind]}, ${p.scale}` },
    { label: "Homes", value: formatRange(p.dwellings) },
    { label: "Bedrooms", value: p.bedrooms },
    { label: "Storeys", value: formatRange(p.storeys) },
  ]
  if (p.scale === "low-rise") {
    lines.push({ label: "Min lot, LMR/TOD", value: minLine(p.minimums.lmr) })
    lines.push({ label: "Min lot, elsewhere", value: minLine(p.minimums.outside) })
  } else {
    lines.push({ label: "Min lot", value: `${minLine(p.minimums.lmr)} (LMR/TOD only)` })
  }
  if (p.dualOcc) lines.push({ label: "Dual occupancy, LMR/TOD", value: minLine(p.dualOcc.lmr) })
  return lines
}

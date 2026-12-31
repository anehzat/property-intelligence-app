// Pieces of the alert email shared by user-alerts.ts: escaping, colours, a lot's facts, the Cotality disclaimers.
// Inline styles and tables only: Gmail drops <style> blocks and does not render SVG.
import type { LegalSection } from "../legal.ts"
import type { Evaluation } from "./evaluate.ts"

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const AREA_LABEL = { lmr: "LMR", tod: "TOD", outside: "Outside LMR/TOD", unknown: "LMR/TOD unknown" } as const

export const C = {
  text: "#1f2328",
  muted: "#59636e",
  border: "#d1d9e0",
  accent: "#0969da",
  flag: "#9a6700",
  band: "#0d1117",
}

export function facts(e: Evaluation): string[] {
  const l = e.listing
  return [
    l.priceLabel ?? "Price not given",
    `${l.landSize} m²`,
    e.frontage !== null ? `${e.frontage} m frontage` : "frontage not checked",
    AREA_LABEL[e.area],
    l.beds !== null ? `existing ${l.beds} bed` : null,
  ].filter((x): x is string => x !== null)
}

export const otherFlags = (e: Evaluation) => e.flags.filter((f) => f !== "Frontage not checked" && f !== "LMR/TOD not checked")

/** Cotality disclaimers in the email footer, as Cotality's display requirements ask. */
export function legalBlock(legal: LegalSection[]): string {
  return legal
    .map(
      (sec) =>
        `<p style="font-size:11px;font-weight:600;margin:12px 0 2px">${esc(sec.title)}</p>${sec.paragraphs.map((p) => `<p style="font-size:11px;color:${C.muted};margin:0 0 4px">${esc(p)}</p>`).join("")}`,
    )
    .join("")
}

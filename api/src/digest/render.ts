// The digest email: counts per suburb, qualifying lots per suburb, Cotality logo and disclaimers.
// Inline styles and tables only: Gmail drops <style> blocks and does not render SVG.
import type { LegalSection } from "../legal.ts"
import type { SuburbResult } from "./collect.ts"
import type { Evaluation } from "./evaluate.ts"
import { listingLinkUrl } from "../../../lib/listing-link.ts"

export interface DigestInput {
  /** Sydney date, "YYYY-MM-DD". */
  date: string
  suburbs: SuburbResult[]
  evaluations: Evaluation[]
  /** Listing ids first seen today. */
  newIds: Set<string>
  legal: LegalSection[]
  logoUrl: string
  /** The NEXT site; each address links to its listing there. */
  appUrl: string
}

export interface DigestEmail {
  subject: string
  html: string
  text: string
}

export const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

const AREA_LABEL = { lmr: "LMR", tod: "TOD", outside: "Outside LMR/TOD", unknown: "LMR/TOD unknown" } as const

export const C = {
  text: "#1f2328",
  muted: "#59636e",
  border: "#d1d9e0",
  accent: "#0969da",
  newBg: "#dafbe1",
  newText: "#1a7f37",
  flag: "#9a6700",
  band: "#0d1117",
}
const TD = `style="padding:6px 10px;border-bottom:1px solid ${C.border};text-align:left"`
const TDN = `style="padding:6px 10px;border-bottom:1px solid ${C.border};text-align:right"`

const landUnknown = (s: SuburbResult) => s.searched.filter((l) => !(l.landSize && l.landSize > 0)).length

/** NEW first, then cheapest; unknown price last. */
function order(newIds: Set<string>) {
  return (x: Evaluation, y: Evaluation) =>
    Number(newIds.has(y.listing.id)) - Number(newIds.has(x.listing.id)) ||
    (x.listing.price ?? Infinity) - (y.listing.price ?? Infinity) ||
    x.listing.address.localeCompare(y.listing.address)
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

export function renderDigest(input: DigestInput): DigestEmail {
  const { date, suburbs, newIds, legal, logoUrl, appUrl } = input
  const qualifying = input.evaluations.filter((e) => e.qualifies)
  const newCount = qualifying.filter((e) => newIds.has(e.listing.id)).length
  const subject = `NEXT opportunities · ${date} · ${qualifying.length} lots (${newCount} new)`
  const bySuburb = suburbs.map((s) => {
    const ids = new Set(s.searched.map((l) => l.id))
    const unchecked = input.evaluations.filter((e) => e.unchecked && ids.has(e.listing.id))
    return { s, rows: qualifying.filter((e) => ids.has(e.listing.id)).sort(order(newIds)), unchecked }
  })
  const allUnchecked = bySuburb.flatMap((b) => b.unchecked)

  // HTML
  const countRows = bySuburb
    .map(({ s, rows, unchecked }) =>
      s.error
        ? `<tr><td ${TD}>${esc(s.suburb)}</td><td colspan="5" style="padding:6px 10px;border-bottom:1px solid ${C.border};color:${C.flag}">could not be searched (${esc(s.error)})</td></tr>`
        : `<tr><td ${TD}>${esc(s.suburb)}</td><td ${TDN}>${s.total}</td><td ${TDN}>${s.searched.length}</td><td ${TDN}>${landUnknown(s)}</td><td ${TDN}>${unchecked.length}</td><td ${TDN}>${rows.length}</td></tr>`,
    )
    .join("")
  const counts = `<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:13px;margin:8px 0 20px">
<tr style="color:${C.muted}"><th ${TD}>Suburb</th><th ${TDN}>Cotality for sale</th><th ${TDN}>Houses / land</th><th ${TDN}>Land size unknown</th><th ${TDN}>Not checked</th><th ${TDN}>Qualifying</th></tr>
${countRows}</table>`

  const linkOf = (e: Evaluation, suburb: string) => listingLinkUrl(appUrl, { id: e.listing.id, suburb })
  const listingHtml = (suburb: string) => (e: Evaluation) => {
    const isNew = newIds.has(e.listing.id)
    const badge = isNew
      ? `<span style="background:${C.newBg};color:${C.newText};font-size:11px;font-weight:600;padding:1px 6px;border-radius:8px;margin-right:6px">NEW</span>`
      : ""
    const designs = e.designs
      .map(
        (d) =>
          `<a href="${esc(d.url)}" style="color:${C.accent}">${esc(d.name)}</a> · ${esc(d.bedrooms)} bed · ${esc(d.dwellings)} dwellings${d.variant === "dual-occupancy" ? " (dual occupancy)" : ""}`,
      )
      .join("<br>")
    const flags = otherFlags(e)
    return `<tr><td style="padding:10px 0;border-bottom:1px solid ${C.border}">
<div style="font-size:14px;font-weight:600">${badge}<a href="${esc(linkOf(e, suburb))}" style="color:${C.text};text-decoration:underline">${esc(e.listing.address)}</a></div>
<div style="font-size:12px;color:${C.muted};margin-top:2px">${facts(e).map(esc).join(" · ")}</div>
<div style="font-size:13px;margin-top:6px">${designs}</div>
${flags.length ? `<div style="font-size:12px;color:${C.flag};margin-top:4px">Check: ${flags.map(esc).join(", ")}</div>` : ""}
</td></tr>`
  }
  const sections = qualifying.length
    ? bySuburb
        .filter(({ rows }) => rows.length)
        .map(
          ({ s, rows }) =>
            `<h3 style="font-size:15px;margin:20px 0 4px">${esc(s.suburb)} (${rows.length})</h3><table cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse">${rows.map(listingHtml(s.suburb)).join("")}</table>`,
        )
        .join("")
    : `<p style="font-size:14px;color:${C.muted}">No qualifying listings today.</p>`
  const uncheckedHtml = allUnchecked.length
    ? `<h3 style="font-size:15px;margin:24px 0 4px">Could not be checked today (${allUnchecked.length})</h3>
<p style="font-size:12px;color:${C.muted};margin:0 0 6px">NSW planning lookups failed for these lots, so whether a design fits is unknown. They are checked again tomorrow.</p>
${allUnchecked.map((e) => `<div style="font-size:13px;margin:4px 0">${esc(e.listing.address)} <span style="font-size:12px;color:${C.flag}">(${e.flags.map(esc).join(", ")})</span></div>`).join("")}`
    : ""
  const legalHtml = legalBlock(legal)

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:0;background:#ffffff">
<div style="max-width:680px;margin:0 auto;padding:16px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${C.text}">
<h2 style="font-size:18px;margin:0 0 4px">Development opportunities · ${esc(date)}</h2>
<p style="font-size:13px;color:${C.muted};margin:0 0 8px">For-sale houses and land where an NSW Housing Pattern Book design with 3+ bedroom homes fits the lot (minimum lot area and width), with zoning that allows it. Land restrictions are listed to check, not excluded. Indicative only, not a substitute for a Section 10.7 planning certificate.</p>
${counts}${sections}${uncheckedHtml}
<div style="margin-top:28px;background:${C.band};padding:12px 16px;border-radius:6px"><img src="${esc(logoUrl)}" alt="Cotality" width="120" style="display:block;height:auto"></div>
<div style="margin-top:4px">${legalHtml}</div>
</div></body></html>`

  // Plain text
  const lines: string[] = [`Development opportunities · ${date}`, ""]
  for (const { s, rows } of bySuburb) {
    lines.push(
      s.error
        ? `${s.suburb}: could not be searched (${s.error})`
        : `${s.suburb}: ${s.total} for sale, ${s.searched.length} houses/land, ${landUnknown(s)} land size unknown, ${bySuburb.find((b) => b.s === s)!.unchecked.length} not checked, ${rows.length} qualify`,
    )
  }
  lines.push("")
  if (!qualifying.length) lines.push("No qualifying listings today.")
  for (const { s, rows } of bySuburb) {
    if (!rows.length) continue
    lines.push(`== ${s.suburb} (${rows.length}) ==`)
    for (const e of rows) {
      lines.push(`${newIds.has(e.listing.id) ? "[NEW] " : ""}${e.listing.address}`, `  ${linkOf(e, s.suburb)}`, `  ${facts(e).join(" · ")}`)
      for (const d of e.designs) {
        lines.push(`  ${d.name} · ${d.bedrooms} bed · ${d.dwellings} dwellings${d.variant === "dual-occupancy" ? " (dual occupancy)" : ""}`)
      }
      const flags = otherFlags(e)
      if (flags.length) lines.push(`  Check: ${flags.join(", ")}`)
    }
    lines.push("")
  }
  if (allUnchecked.length) {
    lines.push(`== Could not be checked today (${allUnchecked.length}) ==`)
    for (const e of allUnchecked) lines.push(`${e.listing.address} (${e.flags.join(", ")})`)
    lines.push("")
  }
  lines.push("Source: Cotality®")
  for (const sec of legal) lines.push("", sec.title, ...sec.paragraphs)
  return { subject, html, text: lines.join("\n") }
}

// Each staff user's alert email: for-sale lots in their suburbs where the designs they build (Settings) fit,
// sent only when something they haven't been emailed before turns up.
import { designNames, designPhrase } from "../../../lib/designs.ts"
import { suburbList } from "../../../lib/alerts.ts"
import type { StoredAlert } from "../../../lib/alert-prefs.ts"
import type { LegalSection } from "../legal.ts"
import type { PrefsRecord } from "../alerts-store.ts"
import type { SuburbResult } from "./collect.ts"
import type { DesignLine, Evaluation } from "./evaluate.ts"
import { listingLinkUrl } from "../../../lib/listing-link.ts"
import { C, esc, facts, legalBlock, otherFlags } from "./render.ts"

/** More than this in one email is unreadable; the rest are still unsent, so they go out on the next run. */
export const MAX_EMAIL_LISTINGS = 50

/** "Marrickville NSW 2204": the form Cotality's suggest service uses. */
export function suburbQuery(s: { name: string; postcode: number | null }): string {
  return s.postcode == null ? `${s.name} NSW` : `${s.name} NSW ${s.postcode}`
}

const key = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ")

/** "YYYY-MM-DD" in Australia/Sydney. */
export function sydneyDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney" }).format(now)
}

/** Weekly alerts go out on Mondays, Sydney time. */
export function isSydneyMonday(now: Date): boolean {
  return new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Sydney", weekday: "short" }).format(now) === "Mon"
}

/** The user's alerts that run today: on, watching at least one suburb, and daily (or weekly on a Monday). */
export function dueAlerts(rec: PrefsRecord, monday: boolean): StoredAlert[] {
  return rec.prefs.alerts.filter(
    (a) => a.active && a.criteria.suburbs.length > 0 && (a.frequency === "Daily digest" || monday),
  )
}

/** Every suburb some due alert of a user with an email watches, as Cotality queries, each once. */
export function unionSuburbs(records: PrefsRecord[], monday: boolean): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const add = (q: string) => {
    if (!seen.has(key(q))) {
      seen.add(key(q))
      out.push(q)
    }
  }
  for (const r of records) if (r.email) for (const a of dueAlerts(r, monday)) a.criteria.suburbs.map(suburbQuery).forEach(add)
  return out
}

export interface Match {
  evaluation: Evaluation
  /** The user's designs that fit this lot. */
  designs: DesignLine[]
  suburb: string
  /** The Cotality suburb query that found the lot, e.g. "Glebe NSW 2037", for the link to it. */
  query: string
  alertIds: string[]
}

/**
 * Lots matching any of the user's due alerts: in a watched suburb, at least the alert's frontage and land size,
 * and a fit for one of the user's designs (any design when they chose none). One entry per lot.
 */
export function matchesFor(rec: PrefsRecord, alerts: StoredAlert[], results: SuburbResult[], evaluations: Evaluation[]): Match[] {
  const byId = new Map(evaluations.map((e) => [e.listing.id, e]))
  const bySuburb = new Map(results.filter((r) => !r.error).map((r) => [key(r.suburb), r]))
  const wanted = rec.prefs.designIds
  const out = new Map<string, Match>()
  for (const a of alerts) {
    const { minFrontage, minLandSize } = a.criteria
    for (const s of a.criteria.suburbs) {
      const result = bySuburb.get(key(suburbQuery(s)))
      if (!result) continue
      for (const l of result.searched) {
        const e = byId.get(l.id)
        if (!e) continue
        if (minFrontage > 0 && !(e.frontage !== null && e.frontage >= minFrontage)) continue
        if (minLandSize > 0 && !(l.landSize !== null && l.landSize >= minLandSize)) continue
        const designs = wanted.length ? e.fits.filter((d) => wanted.includes(d.id)) : e.fits
        if (designs.length === 0) continue
        const m = out.get(l.id)
        if (m) {
          if (!m.alertIds.includes(a.id)) m.alertIds.push(a.id)
        } else {
          out.set(l.id, { evaluation: e, designs, suburb: s.name, query: result.suburb, alertIds: [a.id] })
        }
      }
    }
  }
  return [...out.values()]
}

/** Cheapest first, unknown price last, then by address, so the email reads the same each time. */
function byPrice(x: Match, y: Match): number {
  const a = x.evaluation.listing
  const b = y.evaluation.listing
  return (a.price ?? Infinity) - (b.price ?? Infinity) || a.address.localeCompare(b.address)
}

export interface UserEmailInput {
  rec: PrefsRecord
  date: string
  /** New matches, already limited to MAX_EMAIL_LISTINGS. */
  matches: Match[]
  /** How many new matches there were in all. */
  total: number
  alerts: StoredAlert[]
  legal: LegalSection[]
  logoUrl: string
  appUrl: string
}

/** " · 3-4 bed · 3 homes (dual occupancy)": what follows the design's name. */
const designFacts = (d: DesignLine) =>
  ` · ${d.bedrooms} bed · ${d.dwellings} ${d.dwellings === "1" ? "home" : "homes"}${d.variant === "dual-occupancy" ? " (dual occupancy)" : ""}`

export function renderUserEmail(input: UserEmailInput): { subject: string; html: string; text: string } {
  const { rec, date, matches, total, legal, logoUrl, appUrl } = input
  const designs = rec.prefs.designIds.length ? designPhrase(rec.prefs.designIds) : "a Pattern Book design"
  const suburbs = suburbList(
    input.alerts.flatMap((a) => a.criteria.suburbs).filter((s, i, all) => all.findIndex((t) => t.name === s.name) === i),
  )
  const subject = `NEXT · ${total} new ${total === 1 ? "site" : "sites"} for ${designs} · ${date}`
  const intro = `${total} new for-sale ${total === 1 ? "site" : "sites"} in ${suburbs} where ${designs} fits, by lot area and width, with zoning that allows it.`
  const more = total > matches.length ? `Showing ${matches.length} of ${total}. The rest come in your next alert email.` : ""
  const groups = [...new Set(matches.map((m) => m.suburb))].map((s) => ({
    suburb: s,
    rows: matches.filter((m) => m.suburb === s).sort(byPrice),
  }))
  const alertsUrl = `${appUrl.replace(/\/+$/, "")}/alerts/`
  const chosen = rec.prefs.designIds.length ? designNames(rec.prefs.designIds).join(", ") : "any design"

  const linkOf = (m: Match) => listingLinkUrl(appUrl, { id: m.evaluation.listing.id, suburb: m.query })
  const row = (m: Match) => {
    const flags = otherFlags(m.evaluation)
    return `<tr><td style="padding:10px 0;border-bottom:1px solid ${C.border}">
<div style="font-size:14px;font-weight:600"><a href="${esc(linkOf(m))}" style="color:${C.text};text-decoration:underline">${esc(m.evaluation.listing.address)}</a></div>
<div style="font-size:12px;color:${C.muted};margin-top:2px">${facts(m.evaluation).map(esc).join(" · ")}</div>
<div style="font-size:13px;margin-top:6px">${m.designs.map((d) => `<a href="${esc(d.url)}" style="color:${C.accent}">${esc(d.name)}</a>${esc(designFacts(d))}`).join("<br>")}</div>
${flags.length ? `<div style="font-size:12px;color:${C.flag};margin-top:4px">Check: ${flags.map(esc).join(", ")}</div>` : ""}
</td></tr>`
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:0;background:#ffffff">
<div style="max-width:680px;margin:0 auto;padding:16px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:${C.text}">
<h2 style="font-size:18px;margin:0 0 4px">New sites for your designs · ${esc(date)}</h2>
<p style="font-size:13px;color:${C.muted};margin:0 0 8px">${esc(intro)} Land restrictions are listed to check, not excluded. Indicative only, not a substitute for a Section 10.7 planning certificate.</p>
${more ? `<p style="font-size:13px;margin:0 0 8px">${esc(more)}</p>` : ""}
${groups.map((g) => `<h3 style="font-size:15px;margin:20px 0 4px">${esc(g.suburb)} (${g.rows.length})</h3><table cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse">${g.rows.map(row).join("")}</table>`).join("")}
<p style="font-size:12px;color:${C.muted};margin:24px 0 0">You get this because of your NEXT listing alerts (designs: ${esc(chosen)}). <a href="${esc(alertsUrl)}" style="color:${C.accent}">Change your alerts</a>.</p>
<div style="margin-top:20px;background:${C.band};padding:12px 16px;border-radius:6px"><img src="${esc(logoUrl)}" alt="Cotality" width="120" style="display:block;height:auto"></div>
<div style="margin-top:4px">${legalBlock(legal)}</div>
</div></body></html>`

  const lines = [`New sites for your designs · ${date}`, "", intro]
  if (more) lines.push(more)
  for (const g of groups) {
    lines.push("", `== ${g.suburb} (${g.rows.length}) ==`)
    for (const m of g.rows) {
      lines.push(m.evaluation.listing.address, `  ${linkOf(m)}`, `  ${facts(m.evaluation).join(" · ")}`)
      for (const d of m.designs) lines.push(`  ${d.name}${designFacts(d)}`)
      const flags = otherFlags(m.evaluation)
      if (flags.length) lines.push(`  Check: ${flags.join(", ")}`)
    }
  }
  lines.push("", `You get this because of your NEXT listing alerts (designs: ${chosen}). Change them: ${alertsUrl}`)
  lines.push("", "Source: Cotality®")
  for (const sec of legal) lines.push("", sec.title, ...sec.paragraphs)
  return { subject, html, text: lines.join("\n") }
}

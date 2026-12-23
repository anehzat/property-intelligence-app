// One digest run: collect, evaluate, mark first-seen, render, send. Any failure alerts the operator only.
import type { CotalityClient } from "../cotality.ts"
import { LEGAL_ENTRIES, type LegalSection } from "../legal.ts"
import { collectAll } from "./collect.ts"
import { evaluateListing, mapLimit, type EvalDeps } from "./evaluate.ts"
import { renderDigest } from "./render.ts"
import { markSeen, sydneyDate, type SeenStore } from "./seen.ts"

export interface Mail {
  to: string[]
  subject: string
  html: string
  text: string
}

export interface RunDeps {
  client: CotalityClient
  evalDeps: EvalDeps
  seen: SeenStore
  legal(): Promise<LegalSection[]>
  send(msg: Mail): Promise<void>
  now(): Date
  config: { suburbs: string[]; to: string[]; alertTo: string[]; logoUrl: string }
}

/** At most this many listings go through the NSW lookups at once. */
const NSW_CONCURRENCY = 4

const storedLegal = (): LegalSection[] =>
  LEGAL_ENTRIES.map((e) => ({ key: e.key, title: e.title, paragraphs: e.fallback }))

export async function runDigest(deps: RunDeps): Promise<{ sent: number; qualifying: number }> {
  const date = sydneyDate(deps.now())
  try {
    const suburbs = await collectAll(deps.client, deps.config.suburbs)
    if (suburbs.every((s) => s.error)) {
      throw new Error(`every suburb failed: ${suburbs.map((s) => `${s.suburb}: ${s.error}`).join("; ")}`)
    }
    const listings = suburbs.flatMap((s) => s.searched)
    const evaluations = await mapLimit(listings, NSW_CONCURRENCY, (l) => evaluateListing(l, deps.evalDeps))
    const qualifyingIds = evaluations.filter((e) => e.qualifies).map((e) => e.listing.id)
    const newIds = await markSeen(qualifyingIds, date, deps.seen)
    const legal = await deps.legal().catch(storedLegal)
    const email = renderDigest({ date, suburbs, evaluations, newIds, legal, logoUrl: deps.config.logoUrl })
    await deps.send({ to: deps.config.to, ...email })
    return { sent: 1, qualifying: qualifyingIds.length }
  } catch (e) {
    const message = e instanceof Error ? (e.stack ?? e.message) : String(e)
    await deps
      .send({
        to: deps.config.alertTo,
        subject: `N3X7 digest failed · ${date}`,
        html: `<pre style="font-size:12px;white-space:pre-wrap">${message.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`,
        text: message,
      })
      .catch((sendErr) => console.error("Alert email failed", sendErr))
    throw e
  }
}

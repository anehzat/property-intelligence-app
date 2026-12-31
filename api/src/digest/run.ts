// One digest run: search every suburb a due alert watches, evaluate the lots, then email each user the new ones
// where their designs fit. A failure before the user loop alerts the operator and rethrows. A failure for one user
// is reported to the operator after the others are done, and doesn't fail the run.
import type { CotalityClient } from "../cotality.ts"
import { LEGAL_ENTRIES, type LegalSection } from "../legal.ts"
import type { PrefsRecord, PrefsStore, SentStore } from "../alerts-store.ts"
import { collectAll } from "./collect.ts"
import { evaluateListing, mapLimit, type EvalDeps } from "./evaluate.ts"
import {
  dueAlerts,
  isSydneyMonday,
  sydneyDate,
  matchesFor,
  MAX_EMAIL_LISTINGS,
  renderUserEmail,
  unionSuburbs,
  type Match,
} from "./user-alerts.ts"

export interface Mail {
  to: string[]
  subject: string
  html: string
  text: string
}

export interface RunDeps {
  client: CotalityClient
  evalDeps: EvalDeps
  legal(): Promise<LegalSection[]>
  send(msg: Mail): Promise<void>
  now(): Date
  config: { alertTo: string[]; logoUrl: string; appUrl?: string }
  /** Users' alert settings and what each was already sent. */
  prefs: PrefsStore
  sent: SentStore
  /** A test run: every alert email goes here instead of to its user. */
  testTo?: string[]
}

export interface RunResult {
  /** Lots searched across every due alert's suburbs. */
  searched: number
  /** Alert emails sent to users. */
  userEmails: number
  /** Users whose alert email failed; the operator was told. */
  userFailures: number
}

/** At most this many listings go through the NSW lookups at once. */
const NSW_CONCURRENCY = 4

const storedLegal = (): LegalSection[] =>
  LEGAL_ENTRIES.map((e) => ({ key: e.key, title: e.title, paragraphs: e.fallback }))

const messageOf = (e: unknown) => (e instanceof Error ? (e.stack ?? e.message) : String(e))
const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
const key = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ")

async function alertOperator(deps: RunDeps, subject: string, message: string): Promise<void> {
  await deps
    .send({
      to: deps.config.alertTo,
      subject,
      html: `<pre style="font-size:12px;white-space:pre-wrap">${escHtml(message)}</pre>`,
      text: message,
    })
    .catch((sendErr) => console.error("Alert email failed", sendErr))
}

const byPrice = (x: Match, y: Match) =>
  (x.evaluation.listing.price ?? Infinity) - (y.evaluation.listing.price ?? Infinity) ||
  x.evaluation.listing.address.localeCompare(y.evaluation.listing.address)

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_TEST_RECIPIENTS = 5

/**
 * A manual run's payload, `{"to": ["trong@eronka.com"]}`, makes it a test run; no `to` (the schedule sends `{}`)
 * is the normal run. A bad `to` throws instead of falling back, since the normal run emails everyone.
 */
export function parseTestRecipients(event: unknown): string[] | null {
  const to = (event as { to?: unknown } | null | undefined)?.to
  if (to === undefined) return null
  if (!Array.isArray(to)) throw new Error("Test run: `to` must be a list of email addresses")
  const list = to.map((t) => (typeof t === "string" ? t.trim() : ""))
  if (list.length === 0) throw new Error("Test run: give at least one email address")
  if (list.length > MAX_TEST_RECIPIENTS) throw new Error(`Test run: at most ${MAX_TEST_RECIPIENTS} addresses`)
  const bad = list.filter((t) => !EMAIL.test(t))
  if (bad.length) throw new Error(`Test run: not an email address: ${bad.map((b) => b || "(empty)").join(", ")}`)
  return list
}

/**
 * A test run: each user's alert email (as if nothing had been sent before) goes to `to` instead of the user,
 * failures too, and nothing is stored, so the next scheduled run still sends everyone what's new for them.
 */
export function testRunDeps(deps: RunDeps, to: string[]): RunDeps {
  return {
    ...deps,
    config: { ...deps.config, alertTo: to },
    testTo: to,
    sent: { sentIds: async () => new Set(), record: async () => {} },
    prefs: { ...deps.prefs, putIfUnchanged: async () => true },
  }
}

export async function runDigest(deps: RunDeps): Promise<RunResult> {
  const now = deps.now()
  const date = sydneyDate(now)
  const monday = isSydneyMonday(now)
  const failures: string[] = []
  const result: RunResult = { searched: 0, userEmails: 0, userFailures: 0 }

  let users: PrefsRecord[]
  let collected: Awaited<ReturnType<typeof collectAll>>
  let evaluations: Awaited<ReturnType<typeof evaluateListing>>[]
  let legal: LegalSection[]
  try {
    users = await deps.prefs.all()
    const suburbs = unionSuburbs(users, monday)
    if (!suburbs.length) return result
    collected = await collectAll(deps.client, suburbs)
    if (collected.every((s) => s.error)) {
      throw new Error(`every suburb failed: ${collected.map((s) => `${s.suburb}: ${s.error}`).join("; ")}`)
    }
    const listings = collected.flatMap((s) => s.searched)
    result.searched = listings.length
    evaluations = await mapLimit(listings, NSW_CONCURRENCY, (l) => evaluateListing(l, deps.evalDeps))
    legal = await deps.legal().catch(storedLegal)
  } catch (e) {
    await alertOperator(deps, `NEXT alert emails failed · ${date}`, messageOf(e))
    throw e
  }

  for (const s of collected) {
    if (s.error) failures.push(`Alert suburb ${s.suburb} could not be searched: ${s.error}`)
  }

  for (const rec of users) {
    if (!rec.email) continue
    const alerts = dueAlerts(rec, monday)
    if (!alerts.length) continue
    try {
      const matches = matchesFor(rec, alerts, collected, evaluations)
      if (!matches.length) continue
      const already = await deps.sent.sentIds(rec.userId, matches.map((m) => m.evaluation.listing.id))
      const fresh = matches.filter((m) => !already.has(m.evaluation.listing.id)).sort(byPrice)
      // Only send when there's something new.
      if (!fresh.length) continue
      const shown = fresh.slice(0, MAX_EMAIL_LISTINGS)
      const email = renderUserEmail({
        rec, date, matches: shown, total: fresh.length, alerts, legal,
        logoUrl: deps.config.logoUrl, appUrl: deps.config.appUrl ?? "https://next.eronka.com",
      })
      await deps.send({ to: deps.testTo ?? [rec.email], ...email })
      result.userEmails++
      // Sent before recorded: a failed write may repeat a listing tomorrow, which beats never sending it.
      await deps.sent.record(rec.userId, shown.map((m) => m.evaluation.listing.id), date)
      const triggered = new Set(shown.flatMap((m) => m.alertIds))
      const updated: PrefsRecord = {
        ...rec,
        prefs: { ...rec.prefs, alerts: rec.prefs.alerts.map((a) => (triggered.has(a.id) ? { ...a, lastSentOn: date } : a)) },
      }
      // If the user saved in the meantime their edit wins; "Last triggered" just stays behind for a day.
      await deps.prefs.putIfUnchanged(updated, rec.updatedAt)
    } catch (e) {
      result.userFailures++
      failures.push(`Alert email for user ${rec.userId} failed: ${messageOf(e)}`)
    }
  }

  if (failures.length) await alertOperator(deps, `NEXT alert emails had problems · ${date}`, failures.join("\n\n"))
  return result
}

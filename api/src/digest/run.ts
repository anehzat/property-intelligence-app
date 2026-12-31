// One digest run: collect, evaluate, mark first-seen, render, send the team digest, then each user's alert email.
// A failure in the team part alerts the operator and rethrows. A failure for one user is reported to the operator
// after the others are done, and doesn't fail the run.
import type { CotalityClient } from "../cotality.ts"
import { LEGAL_ENTRIES, type LegalSection } from "../legal.ts"
import type { PrefsRecord, PrefsStore, SentStore } from "../alerts-store.ts"
import { collectAll } from "./collect.ts"
import { evaluateListing, mapLimit, type EvalDeps } from "./evaluate.ts"
import { renderDigest } from "./render.ts"
import { markSeen, sydneyDate, type SeenStore } from "./seen.ts"
import {
  dueAlerts,
  isSydneyMonday,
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
  seen: SeenStore
  legal(): Promise<LegalSection[]>
  send(msg: Mail): Promise<void>
  now(): Date
  config: { suburbs: string[]; to: string[]; alertTo: string[]; logoUrl: string; appUrl?: string }
  /** Users' alert settings and what each was already sent; without both, only the team digest runs. */
  prefs?: PrefsStore
  sent?: SentStore
}

export interface RunResult {
  sent: number
  qualifying: number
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
 * A test run: the team digest goes to `to` only (failures too), no user gets an alert email, and nothing is
 * stored, so NEW badges and what each user was sent stay as the scheduled run left them.
 */
export function testRunDeps(deps: RunDeps, to: string[]): RunDeps {
  return {
    ...deps,
    config: { ...deps.config, to, alertTo: to },
    prefs: undefined,
    sent: undefined,
    seen: { getMany: (ids) => deps.seen.getMany(ids), putIfAbsent: async () => {} },
  }
}

export async function runDigest(deps: RunDeps): Promise<RunResult> {
  const now = deps.now()
  const date = sydneyDate(now)
  const monday = isSydneyMonday(now)
  const failures: string[] = []

  let users: PrefsRecord[] = []
  if (deps.prefs && deps.sent) {
    try {
      users = await deps.prefs.all()
    } catch (e) {
      // The team digest still goes out; nobody gets an alert email today.
      failures.push(`Couldn't read alert settings: ${messageOf(e)}`)
    }
  }

  let result: RunResult
  let collected: Awaited<ReturnType<typeof collectAll>>
  let evaluations: Awaited<ReturnType<typeof evaluateListing>>[]
  let legal: LegalSection[]
  try {
    const teamKeys = new Set(deps.config.suburbs.map(key))
    collected = await collectAll(deps.client, unionSuburbs(deps.config.suburbs, users, monday))
    const team = collected.filter((s) => teamKeys.has(key(s.suburb)))
    if (collected.length && collected.every((s) => s.error)) {
      throw new Error(`every suburb failed: ${collected.map((s) => `${s.suburb}: ${s.error}`).join("; ")}`)
    }
    const listings = collected.flatMap((s) => s.searched)
    evaluations = await mapLimit(listings, NSW_CONCURRENCY, (l) => evaluateListing(l, deps.evalDeps))
    legal = await deps.legal().catch(storedLegal)

    const teamIds = new Set(team.flatMap((s) => s.searched.map((l) => l.id)))
    const teamEvaluations = evaluations.filter((e) => teamIds.has(e.listing.id))
    const qualifyingIds = teamEvaluations.filter((e) => e.qualifies).map((e) => e.listing.id)
    let sent = 0
    if (team.length && deps.config.to.length) {
      const newIds = await markSeen(qualifyingIds, date, deps.seen)
      const email = renderDigest({ date, suburbs: team, evaluations: teamEvaluations, newIds, legal, logoUrl: deps.config.logoUrl, appUrl: deps.config.appUrl ?? "https://next.eronka.com" })
      await deps.send({ to: deps.config.to, ...email })
      sent = 1
    }
    result = { sent, qualifying: qualifyingIds.length, userEmails: 0, userFailures: 0 }
  } catch (e) {
    await alertOperator(deps, `NEXT digest failed · ${date}`, messageOf(e))
    throw e
  }

  for (const s of collected) {
    if (s.error && !deps.config.suburbs.some((t) => key(t) === key(s.suburb))) {
      failures.push(`Alert suburb ${s.suburb} could not be searched: ${s.error}`)
    }
  }

  if (deps.sent && deps.prefs) {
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
        await deps.send({ to: [rec.email], ...email })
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
  }

  if (failures.length) await alertOperator(deps, `NEXT alert emails had problems · ${date}`, failures.join("\n\n"))
  return result
}

// Lambda entry for the daily listing alert emails, run by EventBridge Scheduler at 08:00 Sydney time.
import { SendEmailCommand, SESv2Client } from "@aws-sdk/client-sesv2"
import { createCotality } from "./cotality.ts"
import { nodeEvalDeps } from "./digest/evaluate.ts"
import { parseTestRecipients, runDigest, testRunDeps, type Mail, type RunDeps, type RunResult } from "./digest/run.ts"
import { createDynamoPrefsStore, createDynamoSentStore } from "./alerts-store.ts"
import { loadLegal } from "./legal.ts"
import { loadCreds } from "./secret.ts"

const list = (v: string | undefined) =>
  (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)

const ses = new SESv2Client({})
const from = process.env.DIGEST_FROM ?? ""

async function send(m: Mail): Promise<void> {
  await ses.send(
    new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: m.to },
      Content: {
        Simple: {
          Subject: { Data: m.subject, Charset: "UTF-8" },
          Body: { Html: { Data: m.html, Charset: "UTF-8" }, Text: { Data: m.text, Charset: "UTF-8" } },
        },
      },
    }),
  )
}

/** The schedule invokes with `{}`; `./send-digest.sh <email>…` sends `{"to": [...]}` for a test run. */
export async function handler(event?: unknown): Promise<RunResult> {
  const testTo = parseTestRecipients(event)
  // Always the client credentials: a scheduled run has no signed-in user to link RP Data.
  const client = createCotality(loadCreds)
  const deps: RunDeps = {
    client,
    evalDeps: nodeEvalDeps(),
    legal: () => loadLegal((category, key) => client.legalContent(category, key)),
    send,
    now: () => new Date(),
    prefs: createDynamoPrefsStore(process.env.ALERTS_TABLE ?? ""),
    sent: createDynamoSentStore(process.env.SENT_TABLE ?? ""),
    config: {
      alertTo: list(process.env.DIGEST_ALERT_TO),
      logoUrl: process.env.DIGEST_LOGO_URL ?? "",
      appUrl: process.env.APP_URL ?? "https://next.eronka.com",
    },
  }
  const result = await runDigest(testTo ? testRunDeps(deps, testTo) : deps)
  console.log(JSON.stringify({ msg: testTo ? "test alert emails sent" : "alert emails sent", testTo, ...result }))
  return result
}

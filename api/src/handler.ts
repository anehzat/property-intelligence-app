import type { APIGatewayProxyEventV2 } from "aws-lambda"
import { createCotality } from "./cotality.ts"
import { createActiveIds } from "./off-market.ts"
import { handle, skipEmailsFrom } from "./dispatch.ts"
import { loadLegal, type LegalSection } from "./legal.ts"
import { createRpAuth, type AuthCreds } from "./rpdata-auth.ts"
import { silentFrom } from "./rpdata-silent.ts"
import { createDynamoStore, createKmsCipher } from "./rpdata-store.ts"
import { createTokenManager } from "./rpdata-tokens.ts"
import { createDynamoPrefsStore } from "./alerts-store.ts"
import { loadCreds, loadSecret } from "./secret.ts"

// Missing user fields come through empty, so the auth client reports "unavailable" (502 on /rpdata/*).
async function loadAuthCreds(): Promise<AuthCreds> {
  const j = await loadSecret()
  return {
    authBaseUrl: (j.authBaseUrl ?? "").replace(/\/+$/, ""),
    userClientId: j.userClientId ?? "",
    userClientSecret: j.userClientSecret ?? "",
  }
}

// Module scope: the token and locality caches live as long as the Lambda container.
const cotality = createCotality(loadCreds)
// One per Lambda instance, so the for-sale id cache outlives a request.
const activeIds = createActiveIds(cotality)
const tokens = createTokenManager({
  store: createDynamoStore({
    linksTable: process.env.LINKS_TABLE ?? "",
    accountsTable: process.env.ACCOUNTS_TABLE ?? "",
    cipher: createKmsCipher(process.env.KMS_KEY_ID ?? ""),
  }),
  auth: createRpAuth(loadAuthCreds),
})
const prefs = process.env.ALERTS_TABLE ? createDynamoPrefsStore(process.env.ALERTS_TABLE) : undefined
const redirectOrigins = (process.env.REDIRECT_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean)

/** Disclaimer wording changes rarely: one fetch per container every 6 hours. */
const LEGAL_TTL_MS = 6 * 60 * 60_000
let legalCache: { at: number; sections: Promise<LegalSection[]> } | null = null
function legal(): Promise<LegalSection[]> {
  if (!legalCache || Date.now() - legalCache.at > LEGAL_TTL_MS) {
    legalCache = { at: Date.now(), sections: loadLegal((category, key) => cotality.legalContent(category, key)) }
  }
  return legalCache.sections
}

export async function handler(event: APIGatewayProxyEventV2) {
  return handle(event, loadSecret, (dataAuth, secret) => ({
    client: cotality,
    tokens,
    dataAuth,
    skipEmails: skipEmailsFrom(secret),
    redirectOrigins,
    silent: silentFrom(secret),
    legal,
    activeIds,
    prefs,
  }))
}

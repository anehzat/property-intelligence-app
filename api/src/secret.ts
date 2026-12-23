import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager"
import type { Creds } from "./cotality.ts"
import type { AuthCreds } from "./rpdata-auth.ts"

const secrets = new SecretsManagerClient({})

export interface Secret extends Partial<Creds>, Partial<AuthCreds> {
  dataAuth?: string
  silentApiKey?: string
  silentSecret?: string
  rppBaseUrl?: string
}

let secretPromise: Promise<Secret> | null = null

/** Fetches the secret once per container; a failed fetch is retried on the next call. */
export function loadSecret(): Promise<Secret> {
  secretPromise ??= secrets
    .send(new GetSecretValueCommand({ SecretId: process.env.SECRET_ID }))
    .then((r) => JSON.parse(r.SecretString ?? "{}") as Secret)
    .catch((e) => {
      secretPromise = null
      throw e
    })
  return secretPromise
}

/** The Cotality data client credentials (the shared `client` mode). */
export async function loadCreds(): Promise<Creds> {
  const j = await loadSecret()
  if (!j.clientId || !j.clientSecret || !j.baseUrl) {
    throw new Error("Cotality secret is missing clientId, clientSecret or baseUrl")
  }
  return { clientId: j.clientId, clientSecret: j.clientSecret, baseUrl: j.baseUrl.replace(/\/+$/, "") }
}

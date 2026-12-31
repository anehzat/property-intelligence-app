// The app's side of GET/PUT /alerts: the signed-in user's designs and listing alerts, kept by the API so the
// daily digest can email them.
import type { AlertPrefs, StoredAlert } from "./alert-prefs"
import type { AlertItem } from "./types"
import { fromAlertItem, parsePrefs } from "./alert-prefs.ts"
import { normaliseDesignIds } from "./designs.ts"

export function alertsUrl(apiBase: string): string {
  return `${apiBase.replace(/\/+$/, "")}/alerts`
}

export class AlertsApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "AlertsApiError"
    this.status = status
  }
}

async function call(url: string, token: string, init: RequestInit = {}): Promise<AlertPrefs> {
  let r: Response
  try {
    r = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } })
  } catch {
    throw new AlertsApiError(0, "Can't reach the NEXT API.")
  }
  const body: unknown = await r.json().catch(() => null)
  if (!r.ok) {
    const msg = (body as { error?: unknown } | null)?.error
    throw new AlertsApiError(
      r.status,
      r.status === 401 ? "Your session has expired. Sign in again." : typeof msg === "string" ? msg : `Request failed (${r.status}).`,
    )
  }
  try {
    return parsePrefs(body, true)
  } catch {
    throw new AlertsApiError(r.status, "Unexpected response from the NEXT API.")
  }
}

export function fetchAlertPrefs(apiBase: string, token: string): Promise<AlertPrefs> {
  return call(alertsUrl(apiBase), token)
}

export function saveAlertPrefs(apiBase: string, token: string, prefs: AlertPrefs): Promise<AlertPrefs> {
  return call(alertsUrl(apiBase), token, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(prefs),
  })
}

/**
 * Settings saved in this browser before alerts moved to the API, as prefs to upload once; null when there's
 * nothing worth uploading. Only listing alerts count: the zoning and planning cards are demo content.
 */
export function legacyPrefs(storedAlerts: unknown, storedDesigns: unknown): AlertPrefs | null {
  const alerts: StoredAlert[] = Array.isArray(storedAlerts)
    ? storedAlerts
        .map((a) => (a && typeof a === "object" && "criteria" in a ? fromAlertItem(a as AlertItem) : null))
        .filter((a): a is StoredAlert => a !== null)
    : []
  const designIds = normaliseDesignIds(storedDesigns)
  if (!alerts.length && !designIds.length) return null
  try {
    return parsePrefs({ designIds, alerts })
  } catch {
    // Something the API would refuse (e.g. over the suburb cap): keep the designs, drop the alerts.
    return designIds.length ? { designIds, alerts: [] } : null
  }
}

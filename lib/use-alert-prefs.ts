"use client"

// The signed-in user's designs and listing alerts, loaded from and saved to the API.
// Changes show at once and are saved in order; a failed save says so and reloads what the API holds.
import { useCallback, useEffect, useRef, useState } from "react"
import { emptyPrefs, type AlertPrefs } from "./alert-prefs"
import { AlertsApiError, fetchAlertPrefs, legacyPrefs, saveAlertPrefs } from "./alert-api"
import { getIdToken } from "./auth"
import { config } from "./config"
import { loadJSON, saveJSON } from "./persist"

/** Where earlier versions kept these in the browser; uploaded once, then cleared. */
const LEGACY_KEYS = { alerts: "n3x7.alerts", designs: "n3x7.designs" }

export type AlertPrefsStatus = "loading" | "ready" | "error"

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")

async function token(): Promise<string> {
  const t = await getIdToken()
  if (!t) throw new AlertsApiError(401, "Your session has expired. Sign in again.")
  return t
}

export function useAlertPrefs(signedIn: boolean) {
  const [prefs, setPrefs] = useState<AlertPrefs>(emptyPrefs)
  const [status, setStatus] = useState<AlertPrefsStatus>("loading")
  const [error, setError] = useState<string | null>(null)
  const prefsRef = useRef(prefs)
  const statusRef = useRef(status)
  /** Bumped on every load and sign-out, so answers for an earlier session are dropped. */
  const epoch = useRef(0)
  /** Bumped on every save; only the latest save's answer replaces what's shown. */
  const saveSeq = useRef(0)
  const chain = useRef<Promise<void>>(Promise.resolve())

  const apply = (p: AlertPrefs) => {
    prefsRef.current = p
    setPrefs(p)
  }
  const mark = (s: AlertPrefsStatus) => {
    statusRef.current = s
    setStatus(s)
  }

  const reload = useCallback(async () => {
    const mine = ++epoch.current
    mark("loading")
    setError(null)
    try {
      const t = await token()
      let p = await fetchAlertPrefs(config.apiUrl, t)
      if (!p.alerts.length && !p.designIds.length) {
        const legacy = legacyPrefs(loadJSON<unknown>(LEGACY_KEYS.alerts, null), loadJSON<unknown>(LEGACY_KEYS.designs, null))
        if (legacy) p = await saveAlertPrefs(config.apiUrl, t, legacy)
      }
      // The API now holds the user's settings, so the browser copy is only stale.
      saveJSON(LEGACY_KEYS.alerts, null)
      saveJSON(LEGACY_KEYS.designs, null)
      if (mine !== epoch.current) return
      apply(p)
      mark("ready")
    } catch (e) {
      if (mine !== epoch.current) return
      mark("error")
      setError(messageOf(e))
    }
  }, [])

  useEffect(() => {
    if (signedIn) {
      void reload()
    } else {
      epoch.current++
      apply(emptyPrefs)
      mark("loading")
      setError(null)
    }
  }, [signedIn, reload])

  /** Applies `fn` now and saves the result. Ignored until the settings have loaded, so nothing is overwritten. */
  const update = useCallback((fn: (p: AlertPrefs) => AlertPrefs) => {
    if (statusRef.current !== "ready") return
    const next = fn(prefsRef.current)
    apply(next)
    setError(null)
    const seq = ++saveSeq.current
    const mine = epoch.current
    chain.current = chain.current.then(async () => {
      if (mine !== epoch.current) return
      try {
        const saved = await saveAlertPrefs(config.apiUrl, await token(), next)
        if (mine === epoch.current && seq === saveSeq.current) apply(saved)
      } catch (e) {
        if (mine !== epoch.current) return
        setError(`Couldn't save your alerts: ${messageOf(e)}`)
        try {
          const p = await fetchAlertPrefs(config.apiUrl, await token())
          if (mine === epoch.current && seq === saveSeq.current) apply(p)
        } catch {
          // Still unreachable: keep showing the change, with the error above.
        }
      }
    })
  }, [])

  return { prefs, status, error, update, reload }
}

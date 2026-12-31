"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { properties as allProperties, suburbs, aiReply } from "./mock-data"
import type {
  ChatMessage,
  ContractRequest,
  DemoUser,
  LayerId,
  LiveListing,
  Property,
} from "./types"
import { defaultFilters, filterProperties, type Bounds, type Filters } from "./search"
import { suburbAt } from "./suburb-at"
import type { AddressHit } from "./address-search"
import { loadJSON, saveJSON } from "./persist"
import { normaliseDesignIds } from "./designs"
import { useAlertPrefs, type AlertPrefsStatus } from "./use-alert-prefs"
import type { AlertPrefs } from "./alert-prefs"
import { filterByFrontage, frontageApplies, frontageFor, type FrontageLookup } from "./frontage"
import { filterByStation } from "./stations"
import { config } from "./config"
import { findListingPage, LINK_TYPES, parseListingLink, PENDING_LISTING_KEY } from "./listing-link"
import { connectErrorKey, isRpStatus, redirectUriFor, rpdataEnabled, rpdataUrl, RPDATA_SKIP_KEY, shouldLoadLive } from "./rpdata"
import type { RpErrorKey } from "./rpdata"
import {
  centerOf,
  defaultLiveQuery,
  fetchLive,
  isListingsResponse,
  listingsUrl,
  LiveError,
  type LiveQuery,
} from "./live"
import {
  completeNewPassword as cognitoNewPassword,
  currentUser,
  getIdToken,
  signInWithPassword,
  signOutCognito,
  type SignInResult,
} from "./auth"

export interface FlyTarget {
  center: [number, number]
  zoom: number
  key: number
  /** Jump without animating: restores the view "Search this area" was used from when the map remounts. */
  instant?: boolean
}

export type DataSource = "demo" | "live"

export type RpDataState = "unknown" | "linked" | "unlinked" | "skipped" | "disabled"


export interface LiveState {
  status: "idle" | "loading" | "ok" | "error"
  listings: LiveListing[]
  total: number
  totalPages: number
  /** Cotality's name for the suburb found, e.g. "Glebe NSW" for "glebe". */
  place: string | null
  error: string | null
}

const idleLive: LiveState = { status: "idle", listings: [], total: 0, totalPages: 0, place: null, error: null }

interface N3X7State {
  properties: Property[]
  savedIds: string[]
  isSaved: (id: string) => boolean
  toggleSave: (id: string) => void
  selectedId: string | null
  selectedProperty: Property | null
  setSelectedId: (id: string | null) => void
  drawerOpen: boolean
  openProperty: (id: string) => void
  closeDrawer: () => void
  layers: Record<LayerId, boolean>
  toggleLayer: (id: LayerId) => void
  query: string
  setQuery: (q: string) => void
  chat: ChatMessage[]
  askAi: (question: string) => void
  aiContextId: string | null
  setAiContextId: (id: string | null) => void
  filters: Filters
  setFilters: (patch: Partial<Filters>) => void
  filteredProperties: Property[]
  flyTarget: FlyTarget | null
  contractRequests: Record<string, ContractRequest>
  requestContract: (id: string, message: string) => Promise<void>
  user: DemoUser | null
  hydrated: boolean
  signIn: (email: string, password: string) => Promise<SignInResult>
  completeNewPassword: (newPassword: string) => Promise<SignInResult>
  signOut: () => void
  dataSource: DataSource
  setDataSource: (s: DataSource) => void
  liveQuery: LiveQuery
  setLiveQuery: (patch: Partial<LiveQuery>) => void
  /**
   * "Search this area": Live searches the NSW suburb at `center` without moving the map; Demo keeps
   * the listings inside `bounds`. "none" when no suburb is found there (water, outside NSW, lookup failed).
   */
  searchThisArea: (center: [number, number], zoom: number, bounds: Bounds) => Promise<"ok" | "none">
  /** The address picked in the search bar, pinned on the map until another search. */
  addressPin: AddressHit | null
  /**
   * Flies to an address, pins it and loads its NSW suburb's live listings without moving the map again.
   * "no-suburb" when the suburb lookup fails; the pin and map stay, the listings don't change.
   */
  goToAddress: (hit: AddressHit) => Promise<"ok" | "no-suburb">
  clearAddressPin: () => void
  live: LiveState
  /** Estimated frontage per live listing id (NSW houses and development sites only). */
  liveFrontage: Record<string, FrontageLookup>
  liveMinFrontage: number
  setLiveMinFrontage: (n: number) => void
  /** Max straight-line distance to a station in metres; 0 is Any. Set by each search-bar search. */
  liveNearStationM: number
  setLiveNearStationM: (m: number) => void
  /** The loaded page narrowed by liveMinFrontage then liveNearStationM; drives the list and the map markers. */
  visibleLive: LiveListing[]
  /** Listings hidden by the frontage filter because their frontage isn't known. */
  liveHiddenUnknown: number
  /** Listings hidden by the station filter because they have no NSW station (outside NSW, no coordinates). */
  liveHiddenNoStation: number
  selectedLive: LiveListing | null
  /** Why a listing link from an email didn't open its listing; shown above the live list. */
  listingLinkNotice: string | null
  clearListingLinkNotice: () => void
  openLive: (l: LiveListing) => void
  closeLive: () => void
  savedLive: Record<string, LiveListing>
  toggleSaveLive: (l: LiveListing) => void
  rpdata: RpDataState
  rpUsername: string | null
  /** Whether the API can open RP Data via silent login. */
  rpSilentLogin: boolean
  rpdataError: string | null
  refreshRpData: () => Promise<void>
  connectRpData: (code: string) => Promise<{ ok: true } | { ok: false; error: RpErrorKey }>
  disconnectRpData: () => Promise<void>
  markRpDataUnlinked: () => void
  rpCanSkip: boolean
  skipRpData: () => void
  /** Pattern Book designs the user builds (Settings); their listing alerts look for sites that fit them. */
  designIds: string[]
  setDesignIds: (ids: string[]) => void
  /** The user's designs and listing alerts, kept by the API for the daily alert email. */
  alertPrefs: AlertPrefs
  alertPrefsStatus: AlertPrefsStatus
  alertPrefsError: string | null
  updateAlertPrefs: (fn: (p: AlertPrefs) => AlertPrefs) => void
  reloadAlertPrefs: () => Promise<void>
}

const N3X7Context = createContext<N3X7State | null>(null)

const KEYS = {
  saved: "n3x7.saved",
  contracts: "n3x7.contracts",
  savedLive: "n3x7.savedLive",
}

let msgCounter = 0

export function N3X7Provider({ children }: { children: ReactNode }) {
  const [hydrated, setHydrated] = useState(false)
  const [user, setUser] = useState<DemoUser | null>(null)
  const [savedIds, setSavedIds] = useState<string[]>([])
  const [contractRequests, setContractRequests] = useState<
    Record<string, ContractRequest>
  >({})
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [aiContextId, setAiContextId] = useState<string | null>(null)
  const [filters, setFiltersState] = useState<Filters>(defaultFilters)
  const [flyTarget, setFlyTarget] = useState<FlyTarget | null>(null)
  const [addressPin, setAddressPin] = useState<AddressHit | null>(null)
  const [layers, setLayers] = useState<Record<LayerId, boolean>>({
    listings: true,
    lmr: true,
    tod: true,
    development: false,
    constraints: false,
  })
  const [dataSource, setDataSourceState] = useState<DataSource>("live")
  const [liveQuery, setLiveQueryState] = useState<LiveQuery>(defaultLiveQuery)
  const [live, setLive] = useState<LiveState>(idleLive)
  const [selectedLive, setSelectedLive] = useState<LiveListing | null>(null)
  const [listingLinkNotice, setListingLinkNotice] = useState<string | null>(null)
  const [liveFrontage, setLiveFrontage] = useState<Record<string, FrontageLookup>>({})
  const [liveMinFrontage, setLiveMinFrontage] = useState(0)
  const [liveNearStationM, setLiveNearStationM] = useState(0)
  const [savedLive, setSavedLive] = useState<Record<string, LiveListing>>({})
  const [rpdata, setRpdata] = useState<RpDataState>("unknown")
  const [rpUsername, setRpUsername] = useState<string | null>(null)
  const [rpSilentLogin, setRpSilentLogin] = useState(false)
  const [rpCanSkip, setRpCanSkip] = useState(false)
  const [rpdataError, setRpdataError] = useState<string | null>(null)
  const [chat, setChat] = useState<ChatMessage[]>([
    {
      id: "seed-1",
      role: "assistant",
      content:
        "Hi, I'm NEXT — your AI property analyst. Ask me about TOD areas, LMR upside, frontage, or how suburbs compare. Select a property to give me more context.",
    },
  ])

  // Restore the Cognito session and the browser-only demo state after mount.
  useEffect(() => {
    let alive = true
    // A listing link from an email: kept for after sign-in and RP Data, which redirect to "/" without the query.
    try {
      if (parseListingLink(window.location.search)) {
        sessionStorage.setItem(PENDING_LISTING_KEY, window.location.search)
        window.history.replaceState(null, "", window.location.pathname)
      }
    } catch {}
    currentUser().then((u) => {
      if (!alive) return
      setUser(u)
      setSavedIds(loadJSON<string[]>(KEYS.saved, []))
      setContractRequests(loadJSON<Record<string, ContractRequest>>(KEYS.contracts, {}))
      setSavedLive(loadJSON<Record<string, LiveListing>>(KEYS.savedLive, {}))
      setHydrated(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (hydrated) saveJSON(KEYS.saved, savedIds)
  }, [hydrated, savedIds])
  useEffect(() => {
    if (hydrated) saveJSON(KEYS.contracts, contractRequests)
  }, [hydrated, contractRequests])
  useEffect(() => {
    if (hydrated) saveJSON(KEYS.savedLive, savedLive)
  }, [hydrated, savedLive])
  const alerts = useAlertPrefs(user !== null)
  const designIds = alerts.prefs.designIds
  const updateAlertPrefs = alerts.update
  const setDesignIds = useCallback(
    (ids: string[]) => updateAlertPrefs((p) => ({ ...p, designIds: normaliseDesignIds(ids) })),
    [updateAlertPrefs],
  )

  const toggleSave = useCallback((id: string) => {
    setSavedIds((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    )
  }, [])

  const toggleLayer = useCallback((id: LayerId) => {
    setLayers((prev) => ({ ...prev, [id]: !prev[id] }))
  }, [])

  const openProperty = useCallback((id: string) => {
    setSelectedId(id)
    setDrawerOpen(true)
  }, [])

  const closeDrawer = useCallback(() => setDrawerOpen(false), [])

  const setFilters = useCallback((patch: Partial<Filters>) => {
    // Picking a suburb (or All) replaces a "Search this area" box.
    setFiltersState((prev) => ({ ...prev, ...("suburb" in patch ? { bounds: null } : {}), ...patch }))
    if (patch.suburb) {
      const s = suburbs.find((x) => x.name === patch.suburb)
      if (s) setFlyTarget({ center: s.center, zoom: 15, key: Date.now() })
    }
  }, [])

  // Any filter change returns to the first page unless a page is given.
  // Set by "Search this area" so its results don't fly the map away from where the user panned.
  const noFlyRef = useRef(false)
  // Bumped by every other change to what Live shows, so a slow "Search this area" lookup can't overwrite it.
  const liveSeqRef = useRef(0)
  const setLiveQuery = useCallback((patch: Partial<LiveQuery>) => {
    noFlyRef.current = false
    liveSeqRef.current++
    setListingLinkNotice(null)
    setLiveQueryState((prev) => ({ ...prev, ...patch, page: patch.page ?? 0 }))
  }, [])
  const openLive = useCallback((l: LiveListing) => {
    setDrawerOpen(false)
    setSelectedLive(l)
  }, [])
  const closeLive = useCallback(() => setSelectedLive(null), [])
  const clearListingLinkNotice = useCallback(() => setListingLinkNotice(null), [])

  // Opens the listing an email linked to, once live data can load. The API has no single-listing lookup,
  // so this pages the suburb's houses and land (what the emails list) until the id turns up.
  useEffect(() => {
    if (!user || !shouldLoadLive(rpdata)) return
    let link = null
    try {
      link = parseListingLink(sessionStorage.getItem(PENDING_LISTING_KEY) ?? "")
      sessionStorage.removeItem(PENDING_LISTING_KEY)
    } catch {}
    if (!link) return
    const { id, suburb } = link
    const seq = ++liveSeqRef.current
    const clientAuth = rpdata === "skipped"
    const query: LiveQuery = { ...defaultLiveQuery, suburb, types: LINK_TYPES }
    setDataSourceState("live")
    setLiveNearStationM(0)
    setListingLinkNotice(null)
    ;(async () => {
      let found: Awaited<ReturnType<typeof findListingPage<LiveListing>>> = null
      let error: string | null = null
      try {
        const token = await getIdToken()
        if (!token) throw new Error("Your session has expired. Sign in again.")
        found = await findListingPage(id, (page) =>
          fetchLive(listingsUrl(config.apiUrl, { ...query, page }, clientAuth), token, isListingsResponse),
        )
      } catch (e) {
        error = e instanceof Error ? e.message : "Something went wrong."
      }
      // Another search, "Search this area" or sign-out happened meanwhile: it wins.
      if (liveSeqRef.current !== seq) return
      if (found) {
        const l = found.listing
        noFlyRef.current = true
        setLiveQueryState({ ...query, page: found.page })
        if (l.lat && l.lng) setFlyTarget({ center: [l.lat, l.lng], zoom: 17, key: Date.now() })
        openLive(l)
      } else {
        setLiveQueryState(query)
        setListingLinkNotice(
          error
            ? `Couldn't open the listing from your email: ${error}`
            : `The listing from your email isn't for sale on Cotality any more. Showing houses and land for sale in ${suburb}.`,
        )
      }
    })()
  }, [user, rpdata, openLive])

  // Live listings aren't in the bundled data, so a snapshot is saved alongside the id.
  const toggleSaveLive = useCallback((l: LiveListing) => {
    setSavedLive((prev) => {
      const next = { ...prev }
      if (next[l.id]) delete next[l.id]
      else next[l.id] = l
      return next
    })
  }, [])

  const markRpDataUnlinked = useCallback(() => {
    setRpdata((s) => (s === "disabled" || s === "skipped" ? s : "unlinked"))
    setRpUsername(null)
  }, [])

  // Continue without an RP Data link for this browser session; live data uses the client credentials.
  const skipRpData = useCallback(() => {
    try {
      sessionStorage.setItem(RPDATA_SKIP_KEY, "1")
    } catch {}
    setRpdata("skipped")
  }, [])

  useEffect(() => {
    if (dataSource !== "live" || !user || !shouldLoadLive(rpdata)) return
    let cancelled = false
    setLive((s) => ({ ...s, status: "loading", error: null }))
    ;(async () => {
      try {
        const token = await getIdToken()
        if (!token) throw new Error("Your session has expired. Sign in again.")
        const res = await fetchLive(listingsUrl(config.apiUrl, liveQuery, rpdata === "skipped"), token, isListingsResponse)
        if (cancelled) return
        setLive({
          status: "ok",
          listings: res.listings,
          total: res.total,
          totalPages: res.totalPages,
          place: [res.suburb, res.state].filter(Boolean).join(" "),
          error: null,
        })
        const center = centerOf(res.listings)
        if (center && !noFlyRef.current) setFlyTarget({ center, zoom: 14, key: Date.now() })
        noFlyRef.current = false
      } catch (e) {
        if (!cancelled) {
          noFlyRef.current = false
          if (e instanceof LiveError && e.status === 409) markRpDataUnlinked()
          setLive({ ...idleLive, status: "error", error: e instanceof Error ? e.message : "Something went wrong." })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [dataSource, liveQuery, user, rpdata, markRpDataUnlinked])

  const searchThisArea = useCallback(
    async (center: [number, number], zoom: number, bounds: Bounds): Promise<"ok" | "none"> => {
      // The results belong to this view, so a remounted map (Discover <-> Map) opens here, not at an older search.
      const stay = () => setFlyTarget({ center, zoom, key: Date.now(), instant: true })
      setAddressPin(null)
      if (dataSource === "demo") {
        setFiltersState((prev) => ({ ...prev, suburb: null, bounds }))
        stay()
        return "ok"
      }
      // Bumped, not just read, so a pending address lookup started earlier can't overwrite this search.
      const seq = ++liveSeqRef.current
      const suburb = await suburbAt(center[0], center[1])
      // A search-bar search, sign-out or source switch happened meanwhile: it wins.
      if (liveSeqRef.current !== seq) return "ok"
      if (!suburb) return "none"
      stay()
      noFlyRef.current = true
      // A new object even for the same suburb, so it always reloads.
      setLiveQueryState((prev) => ({ ...prev, suburb, page: 0 }))
      return "ok"
    },
    [dataSource],
  )

  const goToAddress = useCallback(async (hit: AddressHit): Promise<"ok" | "no-suburb"> => {
    // Set before anything else: a listings fetch landing during the suburb lookup must not fly away from the pin.
    noFlyRef.current = true
    setAddressPin(hit)
    setFlyTarget({ center: [hit.lat, hit.lng], zoom: 17, key: Date.now() })
    setDataSourceState("live")
    const seq = ++liveSeqRef.current
    const suburb = await suburbAt(hit.lat, hit.lng)
    // Another search, "Search this area" or sign-out happened meanwhile: it wins.
    if (liveSeqRef.current !== seq) return "ok"
    if (!suburb) return "no-suburb"
    noFlyRef.current = true
    setLiveQueryState((prev) => ({ ...prev, suburb, page: 0 }))
    return "ok"
  }, [])
  const clearAddressPin = useCallback(() => setAddressPin(null), [])

  // A source switch outdates a pending "Search this area" or address lookup.
  const setDataSource = useCallback((s: DataSource) => {
    liveSeqRef.current++
    setDataSourceState(s)
  }, [])

  // Frontage for the loaded page and the open listing (which may be a saved one from another page).
  // frontageFor caches per location, so re-running only costs requests for new or failed lookups.
  useEffect(() => {
    const wanted = [...live.listings, ...(selectedLive ? [selectedLive] : [])].filter(frontageApplies)
    let cancelled = false
    for (const l of wanted) {
      setLiveFrontage((s) => (s[l.id] && s[l.id].status !== "error" ? s : { ...s, [l.id]: { status: "loading" } }))
      frontageFor(l.lat, l.lng).then(
        (value) => {
          if (!cancelled) setLiveFrontage((s) => ({ ...s, [l.id]: { status: "ok", value } }))
        },
        () => {
          if (!cancelled) setLiveFrontage((s) => ({ ...s, [l.id]: { status: "error" } }))
        },
      )
    }
    return () => {
      cancelled = true
    }
  }, [live.listings, selectedLive])

  // A frontage filter belongs to one suburb's search; paging keeps it.
  useEffect(() => {
    setLiveMinFrontage(0)
  }, [liveQuery.suburb])

  const refreshRpData = useCallback(async () => {
    setRpdataError(null)
    try {
      const token = await getIdToken()
      if (!token) throw new Error("Your session has expired. Sign in again.")
      const s = await fetchLive(rpdataUrl(config.apiUrl, "status"), token, isRpStatus)
      let skipped = false
      try {
        skipped = sessionStorage.getItem(RPDATA_SKIP_KEY) === "1"
      } catch {}
      setRpCanSkip(s.canSkip === true)
      setRpdata(s.connected ? "linked" : skipped && s.canSkip === true ? "skipped" : "unlinked")
      setRpUsername(s.connected ? (s.username ?? null) : null)
      setRpSilentLogin(s.silentLogin === true)
    } catch {
      setRpdataError("Couldn't check your RP Data connection.")
    }
  }, [])

  const connectRpData = useCallback(async (code: string) => {
    try {
      const token = await getIdToken()
      if (!token) return { ok: false as const, error: "connect_failed" as const }
      const r = await fetch(rpdataUrl(config.apiUrl, "connect"), {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ code, redirectUri: redirectUriFor(window.location.origin) }),
      })
      const body: unknown = await r.json().catch(() => null)
      const b = (body ?? {}) as { error?: unknown; code?: unknown; connected?: unknown; username?: unknown }
      if (!r.ok) {
        return { ok: false as const, error: connectErrorKey(b.code) }
      }
      try {
        sessionStorage.removeItem(RPDATA_SKIP_KEY)
      } catch {}
      setRpdata("linked")
      setRpUsername(typeof b.username === "string" ? b.username : null)
      return { ok: true as const }
    } catch {
      return { ok: false as const, error: "connect_failed" as const }
    }
  }, [])

  const disconnectRpData = useCallback(async () => {
    const token = await getIdToken()
    if (!token) throw new Error("Your session has expired. Sign in again.")
    const r = await fetch(rpdataUrl(config.apiUrl, "connection"), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!r.ok) throw new Error("Couldn't disconnect RP Data. Please try again.")
    setRpdata("unlinked")
    setRpUsername(null)
  }, [])

  // Once signed in, find out whether this user has linked an RP Data account.
  useEffect(() => {
    if (!user) return
    if (!rpdataEnabled(config.rpdataAuthUrl, config.rpdataClientId)) {
      setRpdata("disabled")
      return
    }
    void refreshRpData()
  }, [user, refreshRpData])

  const requestContract = useCallback(async (id: string, message: string) => {
    await new Promise((r) => setTimeout(r, 800))
    setContractRequests((prev) => ({
      ...prev,
      [id]: { requestedAt: new Date().toISOString(), message },
    }))
    setSavedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const r = await signInWithPassword(email, password)
    if (r.status === "ok") setUser(r.user)
    return r
  }, [])

  const completeNewPassword = useCallback(async (newPassword: string) => {
    const r = await cognitoNewPassword(newPassword)
    if (r.status === "ok") setUser(r.user)
    return r
  }, [])

  // Signing out resets the demo session so each walkthrough starts clean.
  const signOut = useCallback(() => {
    liveSeqRef.current++
    signOutCognito()
    try {
      sessionStorage.removeItem(RPDATA_SKIP_KEY)
    } catch {}
    setDrawerOpen(false)
    setUser(null)
    setSavedIds([])
    setContractRequests({})
    setSavedLive({})
    setDataSourceState("live")
    setLiveQueryState(defaultLiveQuery)
    setLive(idleLive)
    setSelectedLive(null)
    setListingLinkNotice(null)
    setAddressPin(null)
    noFlyRef.current = false
    setRpdata("unknown")
    setRpUsername(null)
    setRpdataError(null)
  }, [])

  const askAi = useCallback((question: string) => {
    const q = question.trim()
    if (!q) return
    const userMsg: ChatMessage = {
      id: `u-${msgCounter++}`,
      role: "user",
      content: q,
    }
    setChat((prev) => [...prev, userMsg])
    const reply = aiReply(q)
    setTimeout(() => {
      setChat((prev) => [
        ...prev,
        { id: `a-${msgCounter++}`, role: "assistant", content: reply },
      ])
    }, 550)
  }, [])

  const selectedProperty = useMemo(
    () => allProperties.find((p) => p.id === selectedId) ?? null,
    [selectedId],
  )

  const filteredProperties = useMemo(
    () => filterProperties(allProperties, filters),
    [filters],
  )

  // Not reset with the suburb (unlike frontage): the search bar sets it together with the suburb.
  const liveFiltered = useMemo(() => {
    const byFrontage = filterByFrontage(live.listings, liveFrontage, liveMinFrontage)
    const byStation = filterByStation(byFrontage.visible, liveNearStationM)
    return { visible: byStation.visible, hiddenUnknown: byFrontage.hiddenUnknown, hiddenNoStation: byStation.hiddenNoStation }
  }, [live.listings, liveFrontage, liveMinFrontage, liveNearStationM])

  const value = useMemo<N3X7State>(
    () => ({
      properties: allProperties,
      savedIds,
      isSaved: (id: string) => savedIds.includes(id) || id in savedLive,
      toggleSave,
      selectedId,
      selectedProperty,
      setSelectedId,
      drawerOpen,
      openProperty,
      closeDrawer,
      layers,
      toggleLayer,
      query,
      setQuery,
      chat,
      askAi,
      aiContextId,
      setAiContextId,
      filters,
      setFilters,
      filteredProperties,
      flyTarget,
      contractRequests,
      requestContract,
      user,
      hydrated,
      signIn,
      completeNewPassword,
      signOut,
      dataSource,
      setDataSource,
      liveQuery,
      setLiveQuery,
      searchThisArea,
      addressPin,
      goToAddress,
      clearAddressPin,
      live,
      liveFrontage,
      liveMinFrontage,
      setLiveMinFrontage,
      liveNearStationM,
      setLiveNearStationM,
      visibleLive: liveFiltered.visible,
      liveHiddenUnknown: liveFiltered.hiddenUnknown,
      liveHiddenNoStation: liveFiltered.hiddenNoStation,
      selectedLive,
      listingLinkNotice,
      clearListingLinkNotice,
      openLive,
      closeLive,
      savedLive,
      toggleSaveLive,
      rpdata,
      rpUsername,
      rpSilentLogin,
      rpdataError,
      refreshRpData,
      connectRpData,
      disconnectRpData,
      markRpDataUnlinked,
      rpCanSkip,
      skipRpData,
      designIds,
      setDesignIds,
      alertPrefs: alerts.prefs,
      alertPrefsStatus: alerts.status,
      alertPrefsError: alerts.error,
      updateAlertPrefs,
      reloadAlertPrefs: alerts.reload,
    }),
    [
      designIds,
      setDesignIds,
      alerts.prefs,
      alerts.status,
      alerts.error,
      updateAlertPrefs,
      alerts.reload,
      savedIds,
      toggleSave,
      selectedId,
      selectedProperty,
      drawerOpen,
      openProperty,
      closeDrawer,
      layers,
      toggleLayer,
      query,
      chat,
      askAi,
      aiContextId,
      filters,
      setFilters,
      filteredProperties,
      flyTarget,
      contractRequests,
      requestContract,
      user,
      hydrated,
      signIn,
      completeNewPassword,
      signOut,
      dataSource,
      liveQuery,
      setLiveQuery,
      searchThisArea,
      addressPin,
      goToAddress,
      clearAddressPin,
      live,
      liveFrontage,
      liveMinFrontage,
      liveNearStationM,
      liveFiltered,
      selectedLive,
      listingLinkNotice,
      clearListingLinkNotice,
      openLive,
      closeLive,
      savedLive,
      toggleSaveLive,
      rpdata,
      rpUsername,
      rpSilentLogin,
      rpdataError,
      refreshRpData,
      connectRpData,
      disconnectRpData,
      markRpDataUnlinked,
      rpCanSkip,
      skipRpData,
    ],
  )

  return <N3X7Context.Provider value={value}>{children}</N3X7Context.Provider>
}

export function useN3X7() {
  const ctx = useContext(N3X7Context)
  if (!ctx) throw new Error("useN3X7 must be used within N3X7Provider")
  return ctx
}

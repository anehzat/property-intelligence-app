"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { ArrowUpRight, MapPin, Search, Sparkles } from "lucide-react"
import { useN3X7 } from "@/lib/store"
import { exampleSearches, suburbs } from "@/lib/mock-data"
import { features } from "@/lib/config"
import { looksLikeAddress, searchAddresses, type AddressHit } from "@/lib/address-search"
import { NEED_SUBURB_MESSAGE, noMatchMessage, routeSearch } from "@/lib/search-route"
import { cn } from "@/lib/utils"

// Example questions only make sense while the demo or the analyst is switched on.
const suggestions: readonly string[] = features.ai || features.demo ? exampleSearches : []
/** Shorter address text matches too many streets to be worth a lookup. */
const MIN_ADDRESS_CHARS = 6
const ADDRESS_DEBOUNCE_MS = 250
const NO_ADDRESS_MESSAGE = "No NSW address starts with that. Try the full street name."
const NO_SUBURB_MESSAGE = "Found the address, but couldn't work out its suburb."
const LOOKUP_FAILED_MESSAGE = "Couldn't reach the NSW address service. Try again."

const isAddressQuery = (q: string) => looksLikeAddress(q) && q.trim().length >= MIN_ADDRESS_CHARS

export function SearchBar() {
  const {
    query,
    setQuery,
    askAi,
    setFilters,
    setDataSource,
    setLiveQuery,
    setLiveNearStationM,
    goToAddress,
    clearAddressPin,
  } = useN3X7()
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // Address suggestions and the text they were found for, so a slow reply for older text is never shown.
  // A null list means the lookup failed, which is not the same as no match.
  const [hits, setHits] = useState<{ for: string; list: AddressHit[] | null }>({ for: "", list: [] })
  const [searching, setSearching] = useState(false)
  const reqId = useRef(0)
  // Enter pressed while an IME (e.g. Vietnamese Telex) is still composing a word
  const enterWhileComposing = useRef(false)
  const router = useRouter()
  const pathname = usePathname()
  const wrapRef = useRef<HTMLDivElement>(null)

  const addressQuery = isAddressQuery(query)

  useEffect(() => {
    const id = ++reqId.current
    if (!isAddressQuery(query)) {
      setSearching(false)
      return
    }
    setSearching(true)
    const t = setTimeout(async () => {
      const list = await searchAddresses(query)
      if (id !== reqId.current) return
      setHits({ for: query, list })
      setSearching(false)
    }, ADDRESS_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [query])

  async function pick(hit: AddressHit) {
    reqId.current++
    setSearching(false)
    setQuery(hit.label)
    setOpen(false)
    setNotice(null)
    if (pathname !== "/") router.push("/")
    if ((await goToAddress(hit)) === "no-suburb") setNotice(NO_SUBURB_MESSAGE)
  }

  async function submit(value: string) {
    const q = value.trim()
    if (!q) return
    if (looksLikeAddress(q)) {
      const current = hits.for === value && hits.list && hits.list.length > 0 ? hits.list : null
      // Typing, a pick or another Enter while this lookup runs makes its answer stale.
      const id = ++reqId.current
      const list = current ?? (await searchAddresses(q))
      if (id !== reqId.current) return
      // This lookup replaced the dropdown's own, so its answer becomes the dropdown's too.
      setSearching(false)
      setHits({ for: value, list })
      if (list && list.length > 0) return pick(list[0])
      // No suburb name starts with a number, so sending this to Cotality would only give a confusing error.
      setOpen(false)
      setNotice(list === null ? LOOKUP_FAILED_MESSAGE : NO_ADDRESS_MESSAGE)
      return
    }
    setQuery(q)
    setOpen(false)
    setNotice(null)
    clearAddressPin()
    const route = routeSearch(q, suburbs, features)
    if (route.kind === "live") {
      // Any suburb switches Discover to live Cotality listings
      setDataSource("live")
      setLiveQuery({ suburb: route.suburb })
      // Every search sets the station radius, so a plain suburb search clears it
      setLiveNearStationM(route.nearStationM)
      if (pathname !== "/") router.push("/")
    } else if (route.kind === "demo") {
      // Searches naming a known demo suburb drive the Discover filters
      setDataSource("demo")
      setFilters(route.patch)
      if (pathname !== "/") router.push("/")
    } else if (route.kind === "need-suburb") {
      setNotice(NEED_SUBURB_MESSAGE)
    } else if (route.kind === "ai") {
      askAi(q)
      router.push("/analyst")
    } else {
      setNotice(noMatchMessage(q))
    }
  }

  const shownHits = hits.for === query ? (hits.list ?? []) : []
  const lookupFailed = hits.for === query && hits.list === null
  const showExamples = !addressQuery && suggestions.length > 0
  const showHint = !addressQuery && !showExamples && !query.trim()

  return (
    <div ref={wrapRef} className="relative w-full max-w-2xl">
      <div
        className={cn(
          "flex h-11 items-center gap-2.5 rounded-xl border bg-card/60 px-3.5 backdrop-blur transition-colors",
          open ? "border-primary/60 ring-3 ring-primary/15" : "border-border",
        )}
      >
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setNotice(null)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return
            if (e.nativeEvent.isComposing) enterWhileComposing.current = true
            else submit(e.currentTarget.value)
          }}
          onCompositionEnd={(e) => {
            if (!enterWhileComposing.current) return
            enterWhileComposing.current = false
            submit(e.currentTarget.value)
          }}
          placeholder={features.ai ? "Search address, suburb or ask N3X7 anything..." : "Search address or suburb..."}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          aria-label={features.ai ? "Search properties or ask N3X7" : "Search properties"}
        />
        <kbd className="hidden shrink-0 items-center gap-1 rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:flex">
          Enter
        </kbd>
      </div>

      {notice && !open && (
        <p role="status" className="absolute top-13 left-0 z-50 w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground shadow-lg">
          {notice}
        </p>
      )}

      {open && addressQuery && (
        <div className="glass absolute top-13 left-0 z-50 w-full overflow-hidden rounded-xl p-1.5 shadow-2xl">
          <p className="px-2.5 py-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Addresses</p>
          {shownHits.map((h) => (
            <button
              key={`${h.label}|${h.lat}|${h.lng}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(h)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent"
            >
              <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{h.label}</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          ))}
          {shownHits.length === 0 && (
            <p role="status" className="px-2.5 py-2 text-sm text-muted-foreground">
              {searching ? "Searching…" : lookupFailed ? LOOKUP_FAILED_MESSAGE : NO_ADDRESS_MESSAGE}
            </p>
          )}
        </div>
      )}

      {open && showExamples && (
        <div className="glass absolute top-13 left-0 z-50 w-full overflow-hidden rounded-xl p-1.5 shadow-2xl">
          <p className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
            {features.ai ? (
              <>
                <Sparkles className="size-3 text-ai" />
                Try asking
              </>
            ) : (
              "Try a suburb"
            )}
          </p>
          {suggestions.map((s) => (
            <button
              key={s}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => submit(s)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-accent"
            >
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{s}</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          ))}
        </div>
      )}

      {open && showHint && (
        <p className="glass absolute top-13 left-0 z-50 w-full rounded-xl px-4 py-3 text-sm text-muted-foreground shadow-2xl">
          Type an address or suburb
        </p>
      )}
    </div>
  )
}

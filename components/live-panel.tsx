"use client"

import { useState } from "react"
import { Info, Loader2, Search, TrendingUp } from "lucide-react"
import { useN3X7 } from "@/lib/store"
import { LIVE_TYPES, landAreaOptions, liveSuburbQuery } from "@/lib/live"
import { frontageOptions } from "@/lib/search"
import { formatDistance, nearStationOptions } from "@/lib/stations"
import { LiveListingCard } from "./live-listing-card"
import { SourceSwitch } from "./source-switch"
import { CotalityDisclaimers, CotalityLogo } from "./cotality-legal"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function LivePanel() {
  const {
    liveQuery: q,
    setLiveQuery,
    live,
    visibleLive,
    liveHiddenUnknown,
    liveHiddenNoStation,
    liveMinFrontage,
    setLiveMinFrontage,
    liveNearStationM,
    setLiveNearStationM,
    listingLinkNotice,
    clearListingLinkNotice,
  } = useN3X7()
  // A radius typed in the search ("within 500m of station") joins the fixed choices
  const stationChoices = nearStationOptions.includes(liveNearStationM)
    ? nearStationOptions
    : [...nearStationOptions, liveNearStationM].sort((a, b) => a - b)
  const emptyCopy =
    q.market === "off" ? "No off-market properties match these filters." : "No listings match these filters."
  const toggleType = (id: string) =>
    setLiveQuery({ types: q.types.includes(id) ? q.types.filter((t) => t !== id) : [...q.types, id] })

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="shrink-0 space-y-3 border-b border-border px-4 py-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
              Property Discovery
              <CotalityLogo />
            </h2>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <TrendingUp className="size-3.5 text-success" />
              {live.status === "ok"
                ? `${live.total} ${q.market === "off" ? "off market" : "for sale"} in ${live.place || q.suburb}`
                : `Live listings in ${q.suburb}`}
            </p>
          </div>
          <SourceSwitch />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Keyed so a search-bar search refills the box */}
          <SuburbInput key={q.suburb} value={q.suburb} onSubmit={(suburb) => setLiveQuery({ suburb })} />
          {LIVE_TYPES.map((t) => (
            <button
              key={t.id}
              onClick={() => toggleType(t.id)}
              aria-pressed={q.types.includes(t.id)}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors",
                q.types.includes(t.id)
                  ? "border-primary/60 bg-primary/15 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
          <label className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground">
            Land
            <select
              value={q.minLandArea}
              onChange={(e) => setLiveQuery({ minLandArea: Number(e.target.value) })}
              className="bg-transparent py-0.5 font-medium text-foreground outline-none"
              aria-label="Minimum land area"
            >
              {landAreaOptions.map((n) => (
                <option key={n} value={n} className="bg-popover">{n === 0 ? "Any" : `${n} m²+`}</option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground">
            Frontage
            <select
              value={liveMinFrontage}
              onChange={(e) => setLiveMinFrontage(Number(e.target.value))}
              className="bg-transparent py-0.5 font-medium text-foreground outline-none"
              aria-label="Minimum frontage"
            >
              {frontageOptions.map((n) => (
                <option key={n} value={n} className="bg-popover">{n === 0 ? "Any" : `${n} m+`}</option>
              ))}
            </select>
          </label>
          <MarketToggle value={q.market} onChange={(market) => setLiveQuery({ market })} />
          <label className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground">
            Near station
            <select
              value={liveNearStationM}
              onChange={(e) => setLiveNearStationM(Number(e.target.value))}
              className="bg-transparent py-0.5 font-medium text-foreground outline-none"
              aria-label="Maximum distance to a station"
            >
              {stationChoices.map((n) => (
                <option key={n} value={n} className="bg-popover">{n === 0 ? "Any" : formatDistance(n)}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
          <Info className="mt-px size-3 shrink-0" />
          Any Australian suburb Cotality knows. Frontage is estimated from NSW cadastre (NSW only). Station distance is straight-line, NSW train and metro stations. TOD flags aren&apos;t available yet.
        </p>
        {listingLinkNotice && (
          <div role="status" className="flex items-start justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
            <span>{listingLinkNotice}</span>
            <button onClick={clearListingLinkNotice} className="shrink-0 text-muted-foreground hover:text-foreground">
              Dismiss
            </button>
          </div>
        )}
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-4 pb-20 lg:pb-4">
          {live.status === "loading" || live.status === "idle" ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading live listings…
            </div>
          ) : live.status === "error" ? (
            <div role="alert" className="glass space-y-3 rounded-2xl p-4 text-center">
              <p className="text-sm text-foreground">{live.error}</p>
              <button
                onClick={() => setLiveQuery({ page: q.page })}
                className="text-xs font-medium text-primary hover:underline"
              >
                Try again
              </button>
            </div>
          ) : live.listings.length === 0 && live.totalPages <= 1 ? (
            <div className="glass rounded-2xl p-4 text-center text-sm text-foreground">
              {emptyCopy}
            </div>
          ) : (
            <>
              {liveHiddenUnknown > 0 && (
                <p className="text-xs text-muted-foreground">{liveHiddenUnknown} hidden: frontage unknown</p>
              )}
              {liveHiddenNoStation > 0 && (
                <p className="text-xs text-muted-foreground">{liveHiddenNoStation} hidden: no NSW station distance</p>
              )}
              {/* The frontage filter only narrows this page, so paging stays available when it hides everything. */}
              {visibleLive.length === 0 ? (
                <div className="glass rounded-2xl p-4 text-center text-sm text-foreground">
                  {emptyCopy}
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
                  {visibleLive.map((l) => (
                    <LiveListingCard key={l.id} listing={l} />
                  ))}
                </div>
              )}
              {live.totalPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={q.page === 0}
                    onClick={() => setLiveQuery({ page: q.page - 1 })}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Page {q.page + 1} of {live.totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={q.page + 1 >= live.totalPages}
                    onClick={() => setLiveQuery({ page: q.page + 1 })}
                  >
                    Next
                  </Button>
                </div>
              )}
              <CotalityDisclaimers />
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  )
}

/** On market (for sale now) or Off market (every other property matching the filters). */
function MarketToggle({ value, onChange }: { value: "on" | "off"; onChange: (v: "on" | "off") => void }) {
  const options = [
    { id: "on", label: "On market" },
    { id: "off", label: "Off market" },
  ] as const
  return (
    <div role="group" aria-label="Market" className="flex overflow-hidden rounded-lg border border-border text-xs">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={cn(
            "px-2.5 py-1.5 font-medium transition-colors",
            value === o.id ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Free-text suburb box: Cotality looks the text up when the user presses Enter or leaves the box. */
function SuburbInput({ value, onSubmit }: { value: string; onSubmit: (suburb: string) => void }) {
  const [draft, setDraft] = useState(value)
  const commit = () => {
    const suburb = liveSuburbQuery(draft)
    if (suburb && suburb !== value) onSubmit(suburb)
    else setDraft(value)
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        commit()
      }}
      className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground focus-within:border-primary/60"
    >
      <Search className="size-3 shrink-0" />
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        // Enter that only finishes an IME word (e.g. Vietnamese Telex) shouldn't search yet
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault()
        }}
        maxLength={60}
        placeholder="Suburb"
        aria-label="Suburb"
        className="w-28 bg-transparent py-0.5 font-medium text-foreground outline-none placeholder:text-muted-foreground"
      />
    </form>
  )
}

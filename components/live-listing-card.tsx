"use client"

import { useMemo } from "react"
import { Bath, BedDouble, Bookmark, Car, LandPlot, MapPin, Ruler, TrainFront } from "lucide-react"
import type { LiveListing } from "@/lib/types"
import { useN3X7 } from "@/lib/store"
import { formatDistance, STATION_CARD_MAX_M, stationFor } from "@/lib/stations"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function LiveListingCard({ listing: l }: { listing: LiveListing }) {
  const { openLive, isSaved, toggleSaveLive, liveFrontage } = useN3X7()
  const f = liveFrontage[l.id]
  const frontage = f?.status === "ok" ? f.value.frontage : null
  const station = useMemo(() => stationFor(l), [l])
  const saved = isSaved(l.id)
  const off = l.market === "off"
  return (
    <div className="glass overflow-hidden rounded-2xl">
      {!off && <img src={l.image ?? "/placeholder.svg"} alt={l.address} className="h-40 w-full object-cover" />}
      <div className="space-y-3 p-4">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{l.address}</h3>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <MapPin className="size-3" />
            {l.suburb} {l.state}
          </p>
        </div>
        {off ? (
          <span className="inline-block rounded-md border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
            Off market
          </span>
        ) : (
          <p className="font-mono text-lg font-semibold text-foreground">{l.priceLabel ?? "Price on request"}</p>
        )}
        <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {l.beds !== null && <span className="flex items-center gap-1"><BedDouble className="size-3.5" />{l.beds}</span>}
          {l.baths !== null && <span className="flex items-center gap-1"><Bath className="size-3.5" />{l.baths}</span>}
          {l.parking !== null && <span className="flex items-center gap-1"><Car className="size-3.5" />{l.parking}</span>}
          {l.landSize !== null && <span className="flex items-center gap-1"><LandPlot className="size-3.5" />{l.landSize} m²</span>}
          {frontage !== null ? (
            <span className="flex items-center gap-1"><Ruler className="size-3.5" />{frontage} m front</span>
          ) : f?.status === "loading" ? (
            <span className="flex items-center gap-1 opacity-60"><Ruler className="size-3.5" />… m front</span>
          ) : null}
          {station && station.distanceM < STATION_CARD_MAX_M && (
            <span className="flex items-center gap-1">
              <TrainFront className="size-3.5" />
              {formatDistance(station.distanceM)} to {station.name}
            </span>
          )}
        </div>
        {!off && (l.agentName || l.agency) && (
          <p className="text-xs text-muted-foreground">
            {[l.agentName, l.agency].filter(Boolean).join(" · ")}
          </p>
        )}
        <div className="flex gap-2">
          <Button size="sm" className="flex-1" onClick={() => openLive(l)}>
            View Details
          </Button>
          <Button
            size="sm"
            variant={saved ? "secondary" : "outline"}
            onClick={() => toggleSaveLive(l)}
            aria-label={saved ? "Unsave" : "Save"}
          >
            <Bookmark className={cn("size-4", saved && "fill-current")} />
          </Button>
        </div>
      </div>
    </div>
  )
}

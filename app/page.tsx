"use client"

import { useState } from "react"
import { List, Map as MapIcon } from "lucide-react"
import { MapPanel } from "@/components/map-panel"
import { DiscoveryPanel } from "@/components/discovery-panel"
import { cn } from "@/lib/utils"

export default function DiscoverPage() {
  // Below lg there isn't room for both, so show one and float a switch.
  const [view, setView] = useState<"list" | "map">("list")

  return (
    <div className="relative flex h-full lg:flex-row">
      {/* Keep the map sized while the list shows: Leaflet can't fly in a 0×0 (display:none) box. */}
      <div
        className={cn(
          "absolute inset-0 min-w-0 lg:visible lg:static lg:flex-1 lg:border-r lg:border-border",
          view === "map" ? "visible" : "pointer-events-none invisible lg:pointer-events-auto",
        )}
      >
        <MapPanel />
      </div>
      <div
        className={cn(
          "h-full min-h-0 flex-1 lg:block lg:w-[400px] lg:flex-none",
          view === "list" ? "block" : "hidden",
        )}
      >
        <DiscoveryPanel />
      </div>

      <button
        type="button"
        onClick={() => setView(view === "list" ? "map" : "list")}
        className="absolute bottom-5 left-1/2 z-[600] flex -translate-x-1/2 items-center gap-2 rounded-full bg-foreground px-4 py-2.5 text-sm font-semibold text-background shadow-xl shadow-black/40 transition-transform active:scale-95 lg:hidden"
      >
        {view === "list" ? (
          <>
            <MapIcon className="size-4" /> Map
          </>
        ) : (
          <>
            <List className="size-4" /> List
          </>
        )}
      </button>
    </div>
  )
}

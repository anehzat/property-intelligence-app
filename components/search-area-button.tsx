"use client"

import { useEffect, useRef, useState } from "react"
import { useMap, useMapEvents } from "react-leaflet"
import L from "leaflet"
import { Loader2, Search } from "lucide-react"
import { useN3X7 } from "@/lib/store"

// Maps whose next move was started by the app (flyTo), not the user.
const programmatic = new WeakSet<L.Map>()

/** Call right before an app-driven move so it doesn't offer "Search this area". */
export function markProgrammaticMove(map: L.Map): void {
  programmatic.add(map)
  // Cleared a tick later, so every moveend listener still sees the flag whatever order they run in.
  map.once("moveend", () => setTimeout(() => programmatic.delete(map)))
}

type PillState = "hidden" | "ready" | "searching" | "none"

const NONE_MS = 2500

/** Google-Maps-style pill: appears after the user pans or zooms, and searches the area in view. */
export function SearchAreaButton() {
  const map = useMap()
  const { dataSource, searchThisArea } = useN3X7()
  const [state, setState] = useState<PillState>("hidden")
  const ref = useRef<HTMLButtonElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Offered on dragend and user zoomend only: invalidateSize on resize also fires moveend.
  // An app move (a new search's results, an opened listing) withdraws the offer; flyTo fires no movestart.
  const offer = () => setState((s) => (s === "searching" ? s : "ready"))
  const withdraw = () => setState((s) => (s === "ready" ? "hidden" : s))
  useMapEvents({
    dragend: offer,
    zoomend: () => (programmatic.has(map) ? withdraw() : offer()),
    moveend: () => {
      if (programmatic.has(map)) withdraw()
    },
  })

  useEffect(() => setState("hidden"), [dataSource])
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  useEffect(() => {
    if (ref.current) {
      L.DomEvent.disableClickPropagation(ref.current)
      L.DomEvent.disableScrollPropagation(ref.current)
    }
  }, [state])

  if (state === "hidden") return null

  const onClick = async () => {
    if (state !== "ready") return
    setState("searching")
    const c = map.getCenter()
    const b = map.getBounds()
    const result = await searchThisArea([c.lat, c.lng], map.getZoom(), {
      south: b.getSouth(),
      west: b.getWest(),
      north: b.getNorth(),
      east: b.getEast(),
    })
    if (result === "ok") {
      setState("hidden")
      return
    }
    setState("none")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState("hidden"), NONE_MS)
  }

  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      disabled={state !== "ready"}
      className="glass absolute top-4 left-1/2 z-[500] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-medium text-foreground shadow-lg transition-colors enabled:hover:bg-accent"
    >
      {state === "searching" ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <Search className="size-4" />
      )}
      {state === "ready" ? "Search this area" : state === "searching" ? "Searching…" : "No suburb here"}
    </button>
  )
}

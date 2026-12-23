"use client"

import { useEffect, useMemo, useState } from "react"
import { Bath, BedDouble, Bookmark, Car, Info, LandPlot, Loader2, MapPin, Phone, Ruler, TrainFront } from "lucide-react"
import { useN3X7 } from "@/lib/store"
import { getIdToken } from "@/lib/auth"
import { config, features } from "@/lib/config"
import { campaignUrl, fetchLive, isLiveCampaign, isLiveSales, LiveError, salesUrl } from "@/lib/live"
import { formatPrice } from "@/lib/format"
import type { LiveCampaign, LiveSale } from "@/lib/types"
import { Sheet, SheetContent } from "@/components/ui/sheet"
import { Button, buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { CotalityDisclaimers, CotalityLogo, OpenInRpData } from "./cotality-legal"
import { BuildablePatterns, BuildablePatternsNswOnly } from "./buildable-patterns"
import { siteChecksCover } from "@/lib/site-checks"
import { planningAreaFor, type PlanningArea } from "@/lib/planning-area"
import { formatDistance, stationFor } from "@/lib/stations"

type CampaignState =
  | { status: "loading" }
  | { status: "ok"; campaign: LiveCampaign }
  | { status: "none" }
  | { status: "error"; message: string }

type SalesState =
  | { status: "loading" }
  | { status: "ok"; sales: LiveSale[] }
  | { status: "error"; message: string }

const saleDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-AU") : "Date unknown")
const salePrice = (s: LiveSale) => (s.priceWithheld ? "Price withheld" : s.price !== null ? formatPrice(s.price) : "Price unknown")

function SalesHistory({ state }: { state: SalesState }) {
  if (state.status === "loading") {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        Loading sales history…
      </p>
    )
  }
  if (state.status === "error") return <p role="alert" className="text-xs text-destructive">{state.message}</p>
  if (state.sales.length === 0) return <p className="text-xs text-muted-foreground">No recorded sales</p>
  const [last, ...rest] = state.sales.slice(0, 5)
  return (
    <div className="space-y-2">
      <p className="rounded-xl border border-border p-3 text-sm text-foreground">
        Last sold {saleDate(last.date)} · {salePrice(last)}
        {last.agency && ` · ${last.agency}`}
      </p>
      {rest.length > 0 && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {rest.map((s, i) => (
            <li key={i}>
              {saleDate(s.date)} · {salePrice(s)}
              {s.agency && ` · ${s.agency}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Tile({ icon: Icon, label, value }: { icon: typeof BedDouble; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border p-3">
      <Icon className="mb-1 size-4 text-muted-foreground" />
      <p className="text-sm font-semibold text-foreground">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  )
}

function PhoneLink({ label, name, phone }: { label: string; name: string | null; phone: string | null }) {
  if (!name && !phone) return null
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
      <div>
        <p className="text-[11px] text-muted-foreground">{label}</p>
        <p className="text-sm font-medium text-foreground">{name ?? "—"}</p>
      </div>
      {phone && (
        <a href={`tel:${phone.replace(/\s+/g, "")}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
          <Phone className="size-4" />
          {phone}
        </a>
      )}
    </div>
  )
}

const AREA_LABEL: Record<PlanningArea | "loading", string> = {
  lmr: "In LMR housing area",
  tod: "In TOD area",
  outside: "Outside LMR and TOD",
  unknown: "Couldn't check LMR/TOD area",
  loading: "Checking LMR/TOD area…",
}

/** LMR/TOD area at a point, from the NSW map layers; null skips the lookup (outside NSW, no listing). */
function usePlanningArea(at: { lat: number; lng: number } | null): PlanningArea | "loading" {
  const [state, setState] = useState<{ key: string; area: PlanningArea } | null>(null)
  const key = at ? `${at.lat},${at.lng}` : ""
  useEffect(() => {
    if (!at) return
    let cancelled = false
    planningAreaFor(at.lat, at.lng).then((area) => !cancelled && setState({ key, area }))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  // A result for another listing never shows on this one.
  return state && state.key === key ? state.area : "loading"
}

export function LiveDrawer() {
  const { selectedLive: l, closeLive, isSaved, toggleSaveLive, markRpDataUnlinked, rpdata, liveFrontage } = useN3X7()
  const lookup = l ? liveFrontage[l.id] : undefined
  const station = useMemo(() => (l ? stationFor(l) : null), [l])
  const front = lookup?.status === "ok" ? lookup.value : null
  const [campaign, setCampaign] = useState<CampaignState>({ status: "loading" })
  const [sales, setSales] = useState<SalesState>({ status: "loading" })
  const clientAuth = rpdata === "skipped"
  const off = l?.market === "off"
  const area = usePlanningArea(l && siteChecksCover(l.state) ? { lat: l.lat, lng: l.lng } : null)

  // Off market: sales history instead of the sale campaign.
  useEffect(() => {
    if (!l || l.market !== "off") return
    let cancelled = false
    setSales({ status: "loading" })
    ;(async () => {
      try {
        const token = await getIdToken()
        if (!token) throw new LiveError(401, "Your session has expired. Sign in again.")
        const r = await fetchLive(salesUrl(config.apiUrl, l.cotalityId, clientAuth), token, isLiveSales)
        if (!cancelled) setSales({ status: "ok", sales: r.sales })
      } catch (e) {
        if (e instanceof LiveError && e.status === 409) markRpDataUnlinked()
        if (!cancelled) setSales({ status: "error", message: e instanceof Error ? e.message : "Couldn't load sales history." })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [l, markRpDataUnlinked, clientAuth])

  useEffect(() => {
    if (!l || l.market === "off") return
    let cancelled = false
    setCampaign({ status: "loading" })
    ;(async () => {
      try {
        const token = await getIdToken()
        if (!token) throw new LiveError(401, "Your session has expired. Sign in again.")
        const c = await fetchLive(campaignUrl(config.apiUrl, l.cotalityId, clientAuth), token, isLiveCampaign)
        if (!cancelled) setCampaign({ status: "ok", campaign: c })
      } catch (e) {
        if (e instanceof LiveError && e.status === 409) markRpDataUnlinked()
        if (cancelled) return
        if (e instanceof LiveError && e.status === 404) setCampaign({ status: "none" })
        else setCampaign({ status: "error", message: e instanceof Error ? e.message : "Couldn't load agent details." })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [l, markRpDataUnlinked, clientAuth])

  return (
    <Sheet open={!!l} onOpenChange={(o) => !o && closeLive()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto bg-background p-0 data-[side=right]:w-full sm:!max-w-lg">
        {l && (
          <>
            {!off && <img src={l.image ?? "/placeholder.svg"} alt={l.address} className="h-60 w-full object-cover" />}
            <div className="space-y-5 p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-md border border-border px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                    Live · Cotality sandbox
                  </span>
                  <CotalityLogo />
                </div>
                <h2 className="mt-2 text-lg font-semibold text-foreground">{l.address}</h2>
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="size-3" />
                  {l.suburb} {l.state}
                </p>
              </div>

              {off ? (
                <p className="font-mono text-2xl font-semibold text-foreground">Off market</p>
              ) : (
              <div>
                <p className="font-mono text-2xl font-semibold text-foreground">{l.priceLabel ?? "Price on request"}</p>
                <p className="text-xs text-muted-foreground">
                  {[l.method, l.listedAt && `listed ${new Date(l.listedAt).toLocaleDateString("en-AU")}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              )}

              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                <Tile icon={BedDouble} label="Beds" value={l.beds?.toString() ?? "—"} />
                <Tile icon={Bath} label="Baths" value={l.baths?.toString() ?? "—"} />
                <Tile icon={Car} label="Cars" value={l.parking?.toString() ?? "—"} />
                <Tile icon={LandPlot} label="Land" value={l.landSize !== null ? `${l.landSize} m²` : "—"} />
                <Tile
                  icon={Ruler}
                  label="Frontage"
                  value={front?.frontage != null ? `≈ ${front.frontage} m` : lookup?.status === "loading" ? "…" : "—"}
                />
              </div>

              {/* Outside NSW (or without coordinates) there's no station to show */}
              {station && (
                <div className="flex items-start gap-3 rounded-xl border border-border p-3">
                  <TrainFront className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[11px] text-muted-foreground">Nearest station</p>
                    <p className="text-sm font-semibold text-foreground">
                      {station.name} · {formatDistance(station.distanceM)}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Straight-line distance to the nearest train or metro station (NSW Spatial Services).
                    </p>
                  </div>
                </div>
              )}

              {(siteChecksCover(l.state) || features.score || front?.frontage != null) && (
              <div className="flex items-start gap-2 rounded-xl border border-border p-3 text-xs text-muted-foreground">
                <Info className="mt-px size-3.5 shrink-0" />
                <div className="space-y-1">
                  {siteChecksCover(l.state) && <p className="font-medium text-foreground">{AREA_LABEL[area]}</p>}
                  {features.score && <p>Not scored yet. N3X7 score isn&apos;t available for live listings.</p>}
                  {front?.frontage != null && (
                    <>
                      <p>Estimated from NSW cadastre lot and road boundaries.</p>
                      {front.otherStreetEdges.map((n, i) => (
                        <p key={i}>Also {n} m to another road</p>
                      ))}
                    </>
                  )}
                </div>
              </div>
              )}

              {siteChecksCover(l.state) ? (
                <BuildablePatterns lot={{ landSize: l.landSize, frontage: front?.frontage ?? null }} area={area} at={{ lat: l.lat, lng: l.lng }} />
              ) : (
                <BuildablePatternsNswOnly state={l.state} />
              )}

              {off ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-foreground">Sales history</h3>
                  <SalesHistory state={sales} />
                </div>
              ) : (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Selling agent</h3>
                {campaign.status === "loading" && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" />
                    Loading agent details…
                  </p>
                )}
                {campaign.status === "ok" && (
                  <>
                    <PhoneLink label="Agent" name={campaign.campaign.agentName} phone={campaign.campaign.agentPhone} />
                    <PhoneLink label="Agency" name={campaign.campaign.agency} phone={campaign.campaign.agencyPhone} />
                    {campaign.campaign.auctionDate && (
                      <p className="text-xs text-muted-foreground">
                        Auction {new Date(campaign.campaign.auctionDate).toLocaleDateString("en-AU")}
                      </p>
                    )}
                  </>
                )}
                {campaign.status === "none" && (
                  <p className="text-xs text-muted-foreground">
                    {[l.agentName, l.agency].filter(Boolean).join(" · ") || "No agent details available."}
                  </p>
                )}
                {campaign.status === "error" && (
                  <p role="alert" className="text-xs text-destructive">{campaign.message}</p>
                )}
              </div>
              )}

              <Button
                className="w-full"
                variant={isSaved(l.id) ? "secondary" : "outline"}
                onClick={() => toggleSaveLive(l)}
              >
                <Bookmark className={cn("size-4", isSaved(l.id) && "fill-current")} />
                {isSaved(l.id) ? "Saved" : "Save"}
              </Button>

              <OpenInRpData target={{ page: "property", propertyId: l.cotalityId }} />

              <CotalityDisclaimers />
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

"use client"

import { ScrollArea } from "@/components/ui/scroll-area"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { ListingAlertDialog, type ListingAlertDraft } from "@/components/listing-alert-dialog"
import { alerts as demoAlerts } from "@/lib/mock-data"
import { listingAlertDescription, listingAlertTitle, suburbsInUse } from "@/lib/alerts"
import { toAlertItem, type StoredAlert } from "@/lib/alert-prefs"
import { useN3X7 } from "@/lib/store"
import { designNames } from "@/lib/designs"
import { suburbLabel } from "@/lib/suburb-search"
import type { AlertItem } from "@/lib/types"
import { useState } from "react"
import { Bell, MapPinned, FileText, Home, Loader2, Pencil, Plus } from "lucide-react"

const categoryMeta: Record<
  AlertItem["category"],
  { label: string; icon: typeof Bell; color: string }
> = {
  zoning: { label: "Zoning", icon: MapPinned, color: "text-chart-4" },
  planning: { label: "Planning", icon: FileText, color: "text-primary" },
  listing: { label: "Listing", icon: Home, color: "text-chart-2" },
}

function newId(): string {
  return `la-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export default function AlertsPage() {
  const { designIds, alertPrefs, alertPrefsStatus, alertPrefsError, updateAlertPrefs, reloadAlertPrefs } = useN3X7()
  // The zoning and planning cards are demo content: their switches aren't saved.
  const [demo, setDemo] = useState<AlertItem[]>(demoAlerts)
  // undefined: closed; null: creating; an alert: editing it
  const [editing, setEditing] = useState<AlertItem | null | undefined>(undefined)

  const listing = alertPrefs.alerts.map(toAlertItem)
  const items = [...listing, ...demo]
  const ready = alertPrefsStatus === "ready"

  const setAlerts = (fn: (alerts: StoredAlert[]) => StoredAlert[]) =>
    updateAlertPrefs((p) => ({ ...p, alerts: fn(p.alerts) }))

  function toggle(alert: AlertItem) {
    if (alert.criteria) setAlerts((all) => all.map((a) => (a.id === alert.id ? { ...a, active: !a.active } : a)))
    else setDemo((prev) => prev.map((a) => (a.id === alert.id ? { ...a, active: !a.active } : a)))
  }

  function save({ criteria, frequency }: ListingAlertDraft) {
    const f = frequency === "Weekly" ? "Weekly" : "Daily digest"
    if (editing) {
      setAlerts((all) => all.map((a) => (a.id === editing.id ? { ...a, criteria, frequency: f } : a)))
    } else {
      setAlerts((all) => [{ id: newId(), criteria, frequency: f, active: true }, ...all])
    }
    setEditing(undefined)
  }

  function remove() {
    if (!editing) return
    setAlerts((all) => all.filter((a) => a.id !== editing.id))
    setEditing(undefined)
  }

  const activeCount = items.filter((a) => a.active).length

  return (
    <ScrollArea className="h-full">
      <div className="mx-auto max-w-4xl px-6 py-8">
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-balance text-2xl font-semibold tracking-tight">
              Alerts &amp; Monitoring
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {activeCount} active {activeCount === 1 ? "alert" : "alerts"} watching planning changes, rezonings and
              new listings.
            </p>
          </div>
          <Button size="sm" className="gap-2" disabled={!ready} onClick={() => setEditing(null)}>
            <Plus className="size-4" />
            New Alert
          </Button>
        </div>

        {alertPrefsStatus === "loading" && (
          <p role="status" className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading your listing alerts…
          </p>
        )}
        {alertPrefsStatus === "error" && (
          <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            <span>Couldn&apos;t load your listing alerts: {alertPrefsError}</span>
            <Button size="sm" variant="outline" onClick={() => void reloadAlertPrefs()}>
              Try again
            </Button>
          </div>
        )}
        {ready && alertPrefsError && (
          <p role="alert" className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            {alertPrefsError}
          </p>
        )}
        {ready && listing.length === 0 && (
          <Card className="mb-3 flex-row items-center justify-between gap-4 border border-dashed p-4">
            <div>
              <p className="font-medium">No listing alerts yet</p>
              <p className="text-sm text-muted-foreground">
                Pick suburbs to watch, and get an email when a site where your designs fit lists for sale.
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setEditing(null)}>
              Create one
            </Button>
          </Card>
        )}

        <div className="flex flex-col gap-3">
          {items.map((alert) => {
            const meta = categoryMeta[alert.category]
            const Icon = meta.icon
            const c = alert.criteria
            // Listing alerts follow the designs chosen in Settings, so their text is written on each render.
            const title = c ? listingAlertTitle(c, designIds) : alert.title
            const description = c ? listingAlertDescription(c, designIds) : alert.description
            return (
              <Card
                key={alert.id}
                className="flex-row items-start gap-4 p-4"
              >
                <div className="mt-0.5 hidden size-10 shrink-0 sm:flex items-center justify-center rounded-lg border border-border bg-muted/40">
                  <Icon className={`size-5 ${meta.color}`} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">{title}</h3>
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                      {meta.label}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {description}
                  </p>
                  {c && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      {c.suburbs.map((s) => (
                        <span
                          key={suburbLabel(s)}
                          className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs"
                        >
                          {s.name}
                        </span>
                      ))}
                      {(designIds.length ? designNames(designIds) : ["Any design"]).map((n) => (
                        <span
                          key={n}
                          className="rounded-md border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs"
                        >
                          {n}
                        </span>
                      ))}
                      {c.minFrontage > 0 && (
                        <span className="rounded-md border border-chart-2/40 bg-chart-2/10 px-2 py-0.5 text-xs">
                          Frontage ≥ {c.minFrontage} m
                        </span>
                      )}
                      {c.minLandSize > 0 && (
                        <span className="rounded-md border border-chart-2/40 bg-chart-2/10 px-2 py-0.5 text-xs">
                          Land ≥ {c.minLandSize.toLocaleString("en-AU")} m²
                        </span>
                      )}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Frequency: {alert.frequency}</span>
                    <span>Last triggered: {alert.lastTriggered}</span>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {c && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={!ready}
                      onClick={() => setEditing(alert)}
                      aria-label={`Edit ${title}`}
                    >
                      <Pencil />
                    </Button>
                  )}
                  <Switch
                    checked={alert.active}
                    disabled={!!c && !ready}
                    onCheckedChange={() => toggle(alert)}
                    aria-label={`Toggle ${title}`}
                  />
                </div>
              </Card>
            )
          })}
        </div>
      </div>

      <ListingAlertDialog
        open={editing !== undefined}
        editing={editing ?? null}
        designIds={designIds}
        otherSuburbs={suburbsInUse(items, editing?.id ?? null)}
        onOpenChange={(o) => !o && setEditing(undefined)}
        onSave={save}
        onDelete={remove}
      />
    </ScrollArea>
  )
}

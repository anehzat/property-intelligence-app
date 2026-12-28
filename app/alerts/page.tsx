"use client"

import { ScrollArea } from "@/components/ui/scroll-area"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { ListingAlertDialog, type ListingAlertDraft } from "@/components/listing-alert-dialog"
import { alerts as seedAlerts } from "@/lib/mock-data"
import { listingAlert, restoreAlerts } from "@/lib/alerts"
import { suburbLabel } from "@/lib/suburb-search"
import { loadJSON, saveJSON } from "@/lib/persist"
import type { AlertItem } from "@/lib/types"
import { useEffect, useState } from "react"
import { Bell, MapPinned, FileText, Home, Pencil, Plus } from "lucide-react"

const STORAGE_KEY = "n3x7.alerts"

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
  const [items, setItems] = useState<AlertItem[]>(seedAlerts)
  const [hydrated, setHydrated] = useState(false)
  // undefined: closed; null: creating; an alert: editing it
  const [editing, setEditing] = useState<AlertItem | null | undefined>(undefined)

  useEffect(() => {
    setItems(restoreAlerts(loadJSON<unknown>(STORAGE_KEY, null), seedAlerts))
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (hydrated) saveJSON(STORAGE_KEY, items)
  }, [hydrated, items])

  function toggle(id: string) {
    setItems((prev) =>
      prev.map((a) => (a.id === id ? { ...a, active: !a.active } : a)),
    )
  }

  function save({ criteria, frequency }: ListingAlertDraft) {
    if (editing) {
      const next = listingAlert(editing.id, criteria, frequency, {
        active: editing.active,
        lastTriggered: editing.lastTriggered,
      })
      setItems((prev) => prev.map((a) => (a.id === editing.id ? next : a)))
    } else {
      setItems((prev) => [listingAlert(newId(), criteria, frequency), ...prev])
    }
    setEditing(undefined)
  }

  function remove() {
    if (!editing) return
    setItems((prev) => prev.filter((a) => a.id !== editing.id))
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
          <Button size="sm" className="gap-2" onClick={() => setEditing(null)}>
            <Plus className="size-4" />
            New Alert
          </Button>
        </div>

        <div className="flex flex-col gap-3">
          {items.map((alert) => {
            const meta = categoryMeta[alert.category]
            const Icon = meta.icon
            const c = alert.criteria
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
                    <h3 className="font-medium">{alert.title}</h3>
                    <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                      {meta.label}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {alert.description}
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
                      <span className="rounded-md border border-chart-2/40 bg-chart-2/10 px-2 py-0.5 text-xs">
                        Frontage {c.minFrontage > 0 ? `≥ ${c.minFrontage} m` : "any"}
                      </span>
                      <span className="rounded-md border border-chart-2/40 bg-chart-2/10 px-2 py-0.5 text-xs">
                        Land {c.minLandSize > 0 ? `≥ ${c.minLandSize.toLocaleString("en-AU")} m²` : "any"}
                      </span>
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
                      onClick={() => setEditing(alert)}
                      aria-label={`Edit ${alert.title}`}
                    >
                      <Pencil />
                    </Button>
                  )}
                  <Switch
                    checked={alert.active}
                    onCheckedChange={() => toggle(alert.id)}
                    aria-label={`Toggle ${alert.title}`}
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
        onOpenChange={(o) => !o && setEditing(undefined)}
        onSave={save}
        onDelete={remove}
      />
    </ScrollArea>
  )
}

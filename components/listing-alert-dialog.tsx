"use client"

import { useEffect, useRef, useState } from "react"
import { Loader2, MapPin, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  alertFrequencies,
  alertFrontageOptions,
  alertLandSizeOptions,
  defaultCriteria,
  listingAlertTitle,
  MAX_ALERT_SUBURBS,
  normaliseCriteria,
  suburbAllowance,
} from "@/lib/alerts"
import { designNames } from "@/lib/designs"
import Link from "next/link"
import { sameSuburb, searchSuburbs, suburbLabel, type SuburbPick } from "@/lib/suburb-search"
import type { AlertItem, ListingCriteria } from "@/lib/types"
import { cn } from "@/lib/utils"

const SEARCH_DELAY_MS = 250

export interface ListingAlertDraft {
  criteria: ListingCriteria
  frequency: string
}

function Choice({
  label,
  options,
  value,
  format,
  onChange,
}: {
  label: string
  options: readonly (number | string)[]
  value: number | string
  format: (v: number | string) => string
  onChange: (v: number | string) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-xs font-medium text-muted-foreground">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={o === value}
            onClick={() => onChange(o)}
            className={cn(
              "rounded-md border px-2.5 py-1 text-xs transition-colors",
              o === value
                ? "border-primary bg-primary/15 text-foreground"
                : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {format(o)}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function SuburbPicker({
  value,
  max,
  onChange,
}: {
  value: SuburbPick[]
  /** How many this alert may hold, after the suburbs the user's other alerts watch. */
  max: number
  onChange: (v: SuburbPick[]) => void
}) {
  const [text, setText] = useState("")
  const [hits, setHits] = useState<SuburbPick[]>([])
  const [status, setStatus] = useState<"idle" | "searching" | "failed">("idle")
  const [active, setActive] = useState(0)
  const seq = useRef(0)
  const full = value.length >= max

  useEffect(() => {
    const id = ++seq.current
    if (!text.trim()) {
      setHits([])
      setStatus("idle")
      return
    }
    setStatus("searching")
    const timer = setTimeout(async () => {
      const r = await searchSuburbs(text)
      if (id !== seq.current) return // a newer keystroke owns the list
      setHits(r ?? [])
      setActive(0)
      setStatus(r ? "idle" : "failed")
    }, SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [text])

  const options = hits.filter((h) => !value.some((v) => sameSuburb(v, h)))

  function add(s: SuburbPick) {
    if (full) return
    onChange([...value, s])
    setText("")
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="alert-suburb" className="text-xs font-medium text-muted-foreground">
        Suburbs ({value.length}/{max})
      </label>
      {max < MAX_ALERT_SUBURBS && (
        <p className="-mt-1 text-xs text-muted-foreground">
          You can watch up to {MAX_ALERT_SUBURBS} suburbs across all your alerts. Your other alerts use{" "}
          {MAX_ALERT_SUBURBS - max}.
        </p>
      )}
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((s) => (
            <li
              key={suburbLabel(s)}
              className="flex items-center gap-1 rounded-md border border-border bg-muted/40 py-0.5 pr-1 pl-2 text-xs"
            >
              {suburbLabel(s)}
              <button
                type="button"
                onClick={() => onChange(value.filter((v) => !sameSuburb(v, s)))}
                aria-label={`Remove ${s.name}`}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          id="alert-suburb"
          value={text}
          disabled={full}
          autoComplete="off"
          placeholder={full ? `Limit of ${MAX_ALERT_SUBURBS} suburbs reached` : "Type a NSW suburb, e.g. Marrickville"}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault()
              setActive((i) => Math.min(i + 1, options.length - 1))
            } else if (e.key === "ArrowUp") {
              e.preventDefault()
              setActive((i) => Math.max(i - 1, 0))
            } else if (e.key === "Enter") {
              e.preventDefault()
              const pick = options[active] ?? options[0]
              if (pick) add(pick)
            }
          }}
          className="pl-8"
        />
        {status === "searching" && (
          <Loader2 className="absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-muted-foreground" />
        )}
      </div>
      {text.trim() && status !== "searching" && (
        <div role="listbox" aria-label="Matching suburbs" className="max-h-44 overflow-y-auto rounded-lg border border-border p-1">
          {options.map((h, i) => (
            <button
              key={suburbLabel(h)}
              type="button"
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => add(h)}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                i === active && "bg-accent",
              )}
            >
              <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate">{h.name}</span>
              {h.postcode != null && <span className="text-xs text-muted-foreground">{h.postcode}</span>}
            </button>
          ))}
          {options.length === 0 && (
            <p role="status" className="px-2 py-1.5 text-sm text-muted-foreground">
              {status === "failed"
                ? "Couldn't reach the NSW suburb lookup. Try again."
                : hits.length
                  ? "Already added."
                  : "No NSW suburb starts with that."}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export function ListingAlertDialog({
  open,
  editing,
  designIds,
  otherSuburbs,
  onOpenChange,
  onSave,
  onDelete,
}: {
  open: boolean
  /** The alert being edited, or null for a new one. */
  editing: AlertItem | null
  /** The designs chosen in Settings. */
  designIds: string[]
  /** Suburbs the user's other alerts watch, which count toward the per-user cap. */
  otherSuburbs: SuburbPick[]
  onOpenChange: (open: boolean) => void
  onSave: (draft: ListingAlertDraft) => void
  onDelete?: () => void
}) {
  const [criteria, setCriteria] = useState<ListingCriteria>(defaultCriteria)
  const [frequency, setFrequency] = useState<string>("Daily digest")

  // Each opening starts from the alert being edited (or the defaults), never from a previous draft.
  useEffect(() => {
    if (!open) return
    setCriteria(editing?.criteria ?? defaultCriteria)
    setFrequency(editing?.frequency ?? "Daily digest")
  }, [open, editing])

  const c = normaliseCriteria(criteria)
  const max = suburbAllowance(criteria.suburbs, otherSuburbs)
  const canSave = c.suburbs.length > 0 && c.suburbs.length <= max

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit listing alert" : "New listing alert"}</DialogTitle>
          <DialogDescription>
            Choose the suburbs to watch. You&apos;ll be notified when a site where your designs fit lists for sale.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          <SuburbPicker
            value={criteria.suburbs}
            max={max}
            onChange={(suburbs) => setCriteria((p) => ({ ...p, suburbs }))}
          />
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-medium text-muted-foreground">Designs you build</p>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
              <span className="text-sm">
                {designIds.length ? designNames(designIds).join(", ") : "Any Pattern Book design that fits"}
              </span>
              <Link
                href="/settings/#designs"
                onClick={() => onOpenChange(false)}
                className="text-xs text-primary hover:underline"
              >
                Change in Settings
              </Link>
            </div>
          </div>
          <Choice
            label="Minimum frontage (optional)"
            options={alertFrontageOptions}
            value={criteria.minFrontage}
            format={(v) => (v === 0 ? "Any" : `${v} m+`)}
            onChange={(v) => setCriteria((p) => ({ ...p, minFrontage: Number(v) }))}
          />
          <Choice
            label="Minimum land size (optional)"
            options={alertLandSizeOptions}
            value={criteria.minLandSize}
            format={(v) => (v === 0 ? "Any" : `${Number(v).toLocaleString("en-AU")} m²+`)}
            onChange={(v) => setCriteria((p) => ({ ...p, minLandSize: Number(v) }))}
          />
          <Choice
            label="Frequency"
            options={alertFrequencies}
            value={frequency}
            format={String}
            onChange={(v) => setFrequency(String(v))}
          />
          <p className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            {canSave ? listingAlertTitle(c, designIds) : "Add at least one suburb."}
          </p>
        </div>

        <DialogFooter className="sm:justify-between">
          {editing && onDelete ? (
            <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={onDelete}>
              Delete alert
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button disabled={!canSave} onClick={() => onSave({ criteria: c, frequency })}>
              {editing ? "Save changes" : "Create alert"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

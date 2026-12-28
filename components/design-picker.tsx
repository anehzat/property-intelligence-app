"use client"

import { Info } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { designDetails, designGroups, groupState, toggleDesign, toggleGroup } from "@/lib/designs"
import type { PatternDesign } from "@/lib/pattern-book"

const groups = designGroups()

function DesignInfo({ design }: { design: PatternDesign }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`${design.name} details`}
            className="rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
          />
        }
      >
        <Info className="size-3.5" />
      </TooltipTrigger>
      <TooltipContent side="right" className="w-72 max-w-[calc(100vw-2rem)] flex-col items-stretch gap-2 px-3 py-2.5">
        <p className="text-sm font-semibold">{design.name}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {designDetails(design).map((l) => (
            <div key={l.label} className="contents">
              <dt className="opacity-70">{l.label}</dt>
              <dd>{l.value}</dd>
            </div>
          ))}
        </dl>
      </TooltipContent>
    </Tooltip>
  )
}

/** Pattern Book designs grouped by kind; each design can be picked on its own, or a whole kind at once. */
export function DesignPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <TooltipProvider delay={150}>
      <div className="flex flex-col gap-3">
        {groups.map((g) => {
          const state = groupState(g, value)
          const picked = g.designs.filter((d) => value.includes(d.id)).length
          return (
            <section key={g.kind} className="rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-medium">
                  {g.label}
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    {picked} of {g.designs.length}
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => onChange(toggleGroup(g, value))}
                  className="rounded px-1.5 py-0.5 text-xs text-primary hover:bg-accent"
                >
                  {state === "all" ? "Clear" : "Select all"}
                </button>
              </div>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {g.designs.map((d) => {
                  const id = `design-${d.id}`
                  return (
                    <li key={d.id} className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent/50">
                      <Checkbox
                        id={id}
                        checked={value.includes(d.id)}
                        onCheckedChange={() => onChange(toggleDesign(d.id, value))}
                      />
                      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                        <span className="block truncate text-sm">{d.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{d.architect}</span>
                      </label>
                      <DesignInfo design={d} />
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </TooltipProvider>
  )
}

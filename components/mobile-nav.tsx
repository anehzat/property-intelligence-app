"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useN3X7 } from "@/lib/store"
import { cn } from "@/lib/utils"
import { isActive, navItems } from "./nav-items"

/** Bottom tab bar for phones, where the sidebar is hidden. */
export function MobileNav() {
  const pathname = usePathname()
  const { savedIds } = useN3X7()

  return (
    <nav
      aria-label="Main"
      className="flex shrink-0 border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {navItems.map(({ short, href, icon: Icon }) => {
        const active = isActive(pathname, href)
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex min-w-0 flex-1 flex-col items-center gap-1 py-2 text-[10px] font-medium transition-colors",
              active ? "text-foreground" : "text-muted-foreground",
            )}
          >
            <Icon className={cn("size-5", active && "text-primary")} />
            <span className="truncate">{short}</span>
            {href === "/saved" && savedIds.length > 0 && (
              <span className="absolute top-1 left-1/2 ml-1.5 rounded-full bg-primary px-1 font-mono text-[9px] leading-[14px] font-semibold text-primary-foreground">
                {savedIds.length}
              </span>
            )}
            {href === "/alerts" && (
              <span className="absolute top-2 left-1/2 ml-2 size-1.5 rounded-full bg-success" />
            )}
          </Link>
        )
      })}
    </nav>
  )
}

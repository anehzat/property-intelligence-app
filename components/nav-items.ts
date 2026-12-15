import { Bell, Bookmark, Compass, Map as MapIcon, Settings, Sparkles } from "lucide-react"
import { features } from "@/lib/config"

/** Main pages, shared by the desktop sidebar and the mobile bottom bar. */
export const navItems = [
  { label: "Discover", short: "Discover", href: "/", icon: Compass },
  { label: "Map", short: "Map", href: "/map", icon: MapIcon },
  { label: "Saved Properties", short: "Saved", href: "/saved", icon: Bookmark },
  ...(features.ai ? [{ label: "AI Analyst", short: "Analyst", href: "/analyst", icon: Sparkles }] : []),
  { label: "Alerts", short: "Alerts", href: "/alerts", icon: Bell },
  { label: "Settings", short: "Settings", href: "/settings", icon: Settings },
]

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href)
}

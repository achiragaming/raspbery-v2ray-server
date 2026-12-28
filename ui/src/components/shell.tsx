import { useQueryClient } from "@tanstack/react-query"
import { Link, Outlet, useLocation } from "@tanstack/react-router"
import {
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  SunIcon,
  type Icon,
} from "@/components/icons"
import { useContext, type ReactNode } from "react"
import { Skeletal } from "@/components/skeletal"
import { Button } from "@/components/ui/button"
import { api, queries } from "@/lib/api"
import { Sampling, useQuery } from "@/lib/query"
import { useTheme, type Theme } from "@/lib/theme"
import { Palette } from "@/components/palette"

const TABS = [
  ["/", "Overview"],
  ["/common", "Common"],
  ["/clash", "Clash"],
  ["/pihole", "Pi-hole"],
  ["/settings", "Settings"],
] as const

const THEMES = {
  system: ["light", MonitorIcon],
  light: ["dark", SunIcon],
  dark: ["system", MoonIcon],
} as const satisfies Record<Theme, unknown>

export function Logo() {
  return (
    <svg viewBox="0 0 20 20" className="size-5" fill="currentColor" aria-hidden>
      <path d="M2 4h9v3H2zM9 8.5h9v3H9zM2 13h9v3H2z" />
    </svg>
  )
}

export function Shell() {
  const cache = useQueryClient()
  const open = useQuery(queries.me).data?.open
  const { theme, setTheme } = useTheme()
  const inSection = useLocation({ select: (l) => l.pathname !== "/" })
  const [next, Icon] = THEMES[theme]
  const signOut = async () => {
    await api("/logout", "POST").catch(() => null)
    cache.clear()
  }
  return (
    <div
      id="page"
      className="h-dvh [scrollbar-gutter:stable] overflow-x-hidden overflow-y-auto"
    >
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur-xl [view-transition-name:header]">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 px-4 sm:px-6">
          <Link
            to="/"
            className="flex h-14 items-center gap-2.5 text-sm font-semibold"
          >
            <Logo />
            Gateway
          </Link>
          <nav className="[scrollbar-width:none] overflow-x-auto max-md:order-last max-md:-mx-4 max-md:w-screen max-md:px-4 max-md:pb-2.5">
            <ul className="flex gap-1">
              {TABS.map(([to, label]) => (
                <li key={to}>
                  <Link
                    to={to}
                    activeOptions={{ exact: to === "/" }}
                    className="flex h-8 items-center rounded-full px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[status=active]:bg-accent data-[status=active]:text-foreground"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Palette />
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Theme: ${theme}`}
              title={`Theme: ${theme}`}
              onClick={() => setTheme(next)}
            >
              <Icon />
            </Button>
            {!open && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Sign out"
                title="Sign out"
                onClick={signOut}
              >
                <LogOutIcon />
              </Button>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6">
        {inSection ? <Outlet /> : <Page />}
      </main>
    </div>
  )
}

/** The page, or its skeleton until React has taken over the prebuilt one. */
function Page() {
  return useContext(Sampling) ? (
    <Skeletal>
      <Outlet />
    </Skeletal>
  ) : (
    <Outlet />
  )
}

export type NavGroup = {
  heading: ReactNode
  items: { to: string; label: string; icon: Icon }[]
}

export function Section({
  title,
  groups,
}: {
  title: string
  groups: NavGroup[]
}) {
  const sampling = useContext(Sampling)
  return (
    <div className="grid gap-6 md:grid-cols-[200px_minmax(0,1fr)] md:gap-10">
      <h1 className="sr-only">{title}</h1>
      <nav className="-mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 md:sticky md:top-22 md:mx-0 md:grid md:gap-6 md:self-start md:px-0">
        {groups.map(({ heading, items }, i) => (
          <div key={i} className="flex gap-1 md:grid">
            {heading && (
              <div className="px-3 pb-1 text-xs font-medium text-muted-foreground max-md:hidden">
                {typeof heading === "string" || !sampling ? (
                  heading
                ) : (
                  <Skeletal>{heading}</Skeletal>
                )}
              </div>
            )}
            <ul className="flex gap-1 md:grid md:gap-0.5">
              {items.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <Link
                    to={to}
                    activeOptions={{ exact: !to.endsWith("/devices") }}
                    className="flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[status=active]:bg-accent data-[status=active]:font-medium data-[status=active]:text-foreground"
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6">
        <Page />
      </div>
    </div>
  )
}

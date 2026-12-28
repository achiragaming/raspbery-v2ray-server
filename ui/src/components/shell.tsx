import { useQueryClient } from "@tanstack/react-query"
import { Link, Outlet, useLocation } from "@tanstack/react-router"
import { useContext } from "react"
import { Alerts } from "@/components/alerts"
import { LogOutIcon } from "@/components/icons"
import { Palette } from "@/components/palette"
import { Skeletal } from "@/components/skeletal"
import { TextRoll } from "@/components/text-roll"
import { ThemeButton } from "@/components/theme-button"
import { Button } from "@/components/ui/button"
import { Glide } from "@/components/ui/glide"
import { api, queries } from "@/lib/api"
import { TABS } from "@/lib/nav"
import { Sampling, useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={cn("size-5", className)}
      fill="currentColor"
      aria-hidden
    >
      <path d="M2 4h9v3H2zM9 8.5h9v3H9zM2 13h9v3H2z" />
    </svg>
  )
}

export function Shell() {
  const cache = useQueryClient()
  const sampling = useContext(Sampling)
  const open = useQuery(queries.me).data?.open
  const home = useLocation({ select: (l) => l.pathname === "/" })
  const signOut = async () => {
    await api("/logout", "POST").catch(() => null)
    cache.clear()
  }
  return (
    <div
      id="page"
      className="relative isolate h-dvh [scrollbar-gutter:stable] overflow-x-hidden overflow-y-auto"
    >
      {!home && <div aria-hidden className="wash" />}
      <header className="page-header sticky top-0 z-30 flex h-20 items-center justify-between gap-4 px-4 [view-transition-name:header] sm:px-10">
        <Link
          to="/"
          className="flex h-11 items-center gap-2.5 rounded-full font-display text-xl font-semibold tracking-tight outline-none focus-visible:underline"
        >
          <Logo />
          Gateway
        </Link>
        <nav className="max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-lg:z-40 max-lg:flex max-lg:justify-center lg:absolute lg:left-1/2 lg:-translate-x-1/2">
          <ul className="relative isolate flex gap-1 rounded-full p-1 bar">
            <Glide
              on="[data-status=active]"
              className="-z-10 rounded-full bg-primary shadow-sm"
            />
            {TABS.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <Link
                  to={to}
                  activeOptions={{ exact: to === "/" }}
                  className="roll-over flex h-10 items-center rounded-full px-4.5 text-sm font-medium whitespace-nowrap transition-colors duration-300 outline-none hover:bg-foreground/5 focus-visible:bg-foreground/10 data-[status=active]:text-primary-foreground max-lg:h-13 max-lg:w-16 max-lg:flex-col max-lg:justify-center max-lg:gap-0.5 max-lg:px-0 max-lg:text-[11px]"
                >
                  <Icon className="size-5 lg:hidden" aria-hidden />
                  <TextRoll>{label}</TextRoll>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center rounded-full p-1 bar">
          <Palette />
          <Alerts />
          <ThemeButton />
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
      </header>
      <main className="pb-32 [view-transition-name:page] lg:pb-16">
        {sampling ? (
          <Skeletal>
            <Outlet />
          </Skeletal>
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  )
}

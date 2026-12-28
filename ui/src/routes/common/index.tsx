import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { heldBy, isOnline } from "@/components/device-about"
import { text } from "@/components/form"
import { ArrowRightIcon, LockIcon, SearchIcon } from "@/components/icons"
import { Door, Page, Round, surface, Tile } from "@/components/panel"
import { Parade } from "@/components/parade"
import { Rolling } from "@/components/rolling"
import { DefaultRoute } from "@/components/route-select"
import { Parts } from "@/components/shapes"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { queries } from "@/lib/api"
import { count, targetName } from "@/lib/format"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

function Network() {
  const navigate = useNavigate()
  const data = useQuery(queries.devices).data
  const addresses = useQuery(queries.addresses).data
  const system = useQuery(queries.system).data
  const devices = data?.devices ?? []
  const schedules = data?.schedules ?? []
  const online = devices.filter(isOnline).length
  const held = devices.filter((d) => heldBy(d).length).length
  const active = schedules.filter((s) => s.enabled)
  return (
    <Page
      title="Network"
      actions={
        <>
          <span className="text-sm text-muted-foreground">Default route</span>
          <DefaultRoute className="min-w-40" />
        </>
      }
    >
      <div className="grid gap-3 lg:grid-cols-4">
        <Tile
          to="/common/devices"
          title="Devices"
          className="min-h-108 lg:col-span-2 lg:row-span-2"
          value={
            <>
              <Rolling value={online} format={count} /> online
            </>
          }
          detail={[`${devices.length} in all`, held && `${held} held back`]
            .filter(Boolean)
            .join(" · ")}
          art={
            <Parade
              devices={devices}
              className="absolute inset-x-0 top-20 bottom-12 h-[calc(100%-8rem)] w-full"
            />
          }
        >
          <Parts
            className="max-w-48"
            parts={[
              { name: "online", count: online, color: "var(--lime)" },
              {
                name: "away",
                count: devices.length - online,
                color: "color-mix(in srgb, var(--foreground) 30%, transparent)",
              },
            ]}
          />
        </Tile>
        <Tile
          to="/common/home"
          title="Home network"
          value={addresses?.now.home?.card ?? addresses?.card ?? "–"}
          detail={addresses?.subnet}
        >
          <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
            {system &&
              (system.dhcp
                ? "Pi-hole gives out the addresses"
                : "The router gives out the addresses")}
          </span>
        </Tile>
        <Tile
          to="/common/schedules"
          title="Schedules"
          value={active.length ? `${active.length} on` : "None on"}
          detail={
            schedules.length > active.length
              ? `${schedules.length - active.length} off`
              : undefined
          }
        >
          <ul className="grid gap-1.5 text-[13px]">
            {active.slice(0, 2).map((s) => (
              <li key={s.name} className="flex justify-between gap-3">
                <span className="truncate">{s.name}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {s.start}–{s.end}
                </span>
              </li>
            ))}
          </ul>
        </Tile>
        <section
          className={cn(
            surface,
            "min-h-56 justify-between gap-6 p-6 lg:col-span-2"
          )}
        >
          <div className="flex items-center gap-4">
            <Round icon={SearchIcon} />
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              Where does a site go?
            </h2>
          </div>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              const site = text(new FormData(event.currentTarget), "site")
              void navigate({ to: "/common/lookup", search: { site } })
            }}
          >
            <Input
              name="site"
              aria-label="Website"
              placeholder="github.com"
              required
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              className="h-12"
            />
            <Button type="submit" size="icon-lg" aria-label="Look it up">
              <ArrowRightIcon />
            </Button>
          </form>
        </section>
      </div>
      <Door
        to="/common/system"
        icon={LockIcon}
        title="System config"
        detail={
          system &&
          `${system.rules.length} rules before every config, then ${targetName(system.default)}`
        }
      />
    </Page>
  )
}

export const Route = createFileRoute("/common/")({
  loader: load([
    queries.devices,
    queries.addresses,
    queries.system,
    queries.routing,
  ]),
  component: Network,
})

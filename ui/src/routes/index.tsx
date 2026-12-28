import { createFileRoute, Link } from "@tanstack/react-router"
import { useState, type ReactNode } from "react"
import { Aurora } from "@/components/aurora"
import { Cable } from "@/components/cable"
import { Carousel } from "@/components/carousel"
import { DOWN, Key, UP } from "@/components/charts"
import { DeviceCard } from "@/components/device-card"
import {
  heldBy,
  isNew,
  isOnline,
  nameOf,
  pictureOf,
} from "@/components/device-about"
import { ExitDetails, isHidden, where } from "@/components/exit-details"
import { useMessage, type Mood } from "@/components/internet-status"
import { Island } from "@/components/island"
import { LiveChart, type Sample } from "@/components/live-chart"
import { Dot, Enter, Load, room } from "@/components/panel"
import { PauseMenu } from "@/components/pause-menu"
import { Rolling } from "@/components/rolling"
import { DefaultRoute, RouteSelect } from "@/components/route-select"
import { Segments } from "@/components/segments"
import { Parts } from "@/components/shapes"
import { Smoke } from "@/components/smoke"
import { Stack } from "@/components/stack"
import { Stories, type Story } from "@/components/stories"
import { Button } from "@/components/ui/button"
import { queries, type Device, type Overview as Data } from "@/lib/api"
import {
  ago,
  bytes,
  count,
  isPast,
  mbps,
  recent,
  targetName,
} from "@/lib/format"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

const NONE: Sample[] = []
const NOBODY: Device[] = []
const one = (n: number) => n.toFixed(1)
const whole = (n: number) => count(Math.round(n))

const MOODS: Record<Mood, string> = {
  good: "border-lime text-lime-text",
  slow: "border-warning bg-warning/15 text-foreground",
  down: "border-destructive bg-destructive/20 text-foreground",
  paused: "border-foreground/40 text-foreground",
}

/** How fast it goes, and how fast it went in the last minute and a half. */
function Speed({ live }: { live: Sample[] }) {
  const [down, up] = recent(live)
  return (
    <Link
      to="/clash/traffic"
      className="group/tile relative block overflow-hidden rounded-[2rem] glass-deep outline-none focus-visible:border-ring"
    >
      <div className="flex items-start justify-between p-6 pb-0">
        <div className="flex gap-8">
          {[
            { ...DOWN, value: down },
            { ...UP, value: up },
          ].map((s) => (
            <div key={s.key} className="grid gap-0.5">
              <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <Key color={s.color} />
                {s.name}
              </span>
              <span className="flex items-baseline gap-1.5 font-display text-4xl font-semibold tracking-tight">
                <Rolling value={mbps(s.value)} format={one} />
                <span className="font-sans text-xs font-normal text-muted-foreground">
                  Mbps
                </span>
              </span>
            </div>
          ))}
        </div>
        <Enter />
      </div>
      <LiveChart data={live} bare className="h-40" />
    </Link>
  )
}

function Glass({
  to,
  title,
  children,
  i,
}: {
  to: string
  title: string
  children: ReactNode
  i: number
}) {
  return (
    <Link
      to={to}
      style={{ "--i": i } as React.CSSProperties}
      className="group/tile rise grid content-between gap-4 rounded-[2rem] p-6 glass outline-none focus-visible:border-ring"
    >
      <div className="flex items-start justify-between">
        <h2 className="pt-2 text-sm text-muted-foreground" data-known>
          {title}
        </h2>
        <Enter />
      </div>
      {children}
    </Link>
  )
}

const figure =
  "flex items-baseline gap-2 font-display text-5xl font-semibold tracking-tight [&>small]:font-sans [&>small]:text-sm [&>small]:font-normal [&>small]:tracking-normal [&>small]:text-muted-foreground"

function Legend({ parts }: { parts: { name: string; count: number }[] }) {
  return (
    <span className="flex flex-wrap gap-x-4 text-[13px] text-muted-foreground tabular-nums">
      {parts.map((p) => (
        <span key={p.name}>
          <span className="text-foreground">{count(p.count)}</span> {p.name}
        </span>
      ))}
    </span>
  )
}

function Cards({ o, devices }: { o: Data; devices: Device[] }) {
  const usage = useQuery(queries.usage(1)).data
  const online = devices.filter(isOnline).length
  const held = devices.filter((d) => heldBy(d).length).length
  const here = [
    { name: "online", count: online, color: "var(--lime)" },
    {
      name: "away",
      count: devices.length - online,
      color: "color-mix(in srgb, var(--foreground) 30%, transparent)",
    },
  ]
  const { queries: q, blocking } = o.pihole
  const hours = usage?.points.filter((p) => isPast(p.t)).slice(-24) ?? []
  const most = Math.max(1, ...hours.map((p) => p.down + p.up))
  const used = (usage?.total[0] ?? 0) + (usage?.total[1] ?? 0)
  const [amount, unit] = bytes(used).split(" ")
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
      <Glass to="/common/devices" title="Devices" i={1}>
        <span className={figure}>
          <Rolling value={online} format={whole} />
          <small>online</small>
        </span>
        <div className="grid gap-2.5">
          <Parts parts={here} />
          <Legend parts={[here[1], { name: "held back", count: held }]} />
        </div>
      </Glass>
      <Glass to="/pihole" title="Blocked" i={2}>
        <span className={figure}>
          <Rolling value={q?.percent_blocked ?? 0} format={one} />
          <small>
            {o.pihole.up
              ? blocking?.blocking === "enabled"
                ? "% of lookups"
                : "% (off now)"
              : "Pi-hole is down"}
          </small>
        </span>
        <div className="grid gap-2.5">
          <Parts
            parts={[
              {
                name: "blocked",
                count: q?.blocked ?? 0,
                color: "var(--chart-3)",
              },
              {
                name: "answered",
                count: (q?.total ?? 0) - (q?.blocked ?? 0),
                color: "color-mix(in srgb, var(--foreground) 30%, transparent)",
              },
            ]}
          />
          <Legend parts={[{ name: "lookups", count: q?.total ?? 0 }]} />
        </div>
      </Glass>
      <Glass to="/clash/traffic" title="Used today" i={3}>
        <span className={figure}>
          <Rolling value={Number(amount)} format={() => amount} />
          <small>{unit}</small>
        </span>
        <div className="flex h-9.5 items-end gap-1" aria-hidden>
          {hours.map((p, i) => (
            <span
              key={p.t}
              className={cn(
                "min-w-0 flex-1 rounded-full transition-[height] duration-700 ease-fluid",
                i === hours.length - 1 ? "bg-lime" : "bg-foreground/30"
              )}
              style={{
                height: `${Math.max(12, ((p.down + p.up) / most) * 100)}%`,
              }}
            />
          ))}
        </div>
      </Glass>
    </div>
  )
}

function Hero({ o }: { o: Data }) {
  const devices = useQuery(queries.devices).data?.devices ?? NOBODY
  const live = useQuery(queries.traffic).data ?? NONE
  const { mood, head, title, text, action } = useMessage(o, devices)
  const { ms, silent } = o.internet
  const [down, up] = recent(live)
  const quiet = mood === "good" && !o.sync_error
  return (
    <section
      aria-label="Internet"
      className="relative isolate -mt-20 overflow-hidden rounded-b-[2.5rem] pt-24 pb-8 hero lg:pt-28"
    >
      <div className="absolute inset-0 -z-10">
        <Smoke speed={Math.min(1, Math.log10(1 + mbps(down + up)) / 2.2)} />
      </div>
      <div
        className={cn(
          room,
          "grid gap-x-8 gap-y-6 lg:min-h-[42rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_19rem]"
        )}
      >
        <div className="flex min-w-0 flex-col">
          <h1 className="rise font-display text-[clamp(3rem,6.2vw,6.25rem)] leading-[0.92] font-semibold tracking-[-0.045em] uppercase">
            {head[0]}
            <br />
            {head[1]}
          </h1>
          <div
            className="rise mt-6 grid justify-items-start gap-3 lg:min-h-44"
            style={{ "--i": 1 } as React.CSSProperties}
            aria-live="polite"
          >
            <span
              className={cn(
                "inline-flex h-10 max-w-full items-center gap-2.5 rounded-full border px-4 text-sm font-medium",
                MOODS[mood]
              )}
            >
              {mood === "slow" ? (
                <span className="size-2 shrink-0 rounded-full bg-warning" />
              ) : (
                <Dot
                  ok={mood === "paused" ? null : mood === "good"}
                  live={mood === "good"}
                />
              )}
              <span className="truncate">
                {mood === "good"
                  ? [o.active, silent ? "no ping" : ms && `${ms} ms`]
                      .filter(Boolean)
                      .join(" · ")
                  : title}
              </span>
            </span>
            {!quiet && (
              <>
                <p className="max-w-md text-pretty text-muted-foreground">
                  {o.sync_error ?? text}
                </p>
                {action && (
                  <div className="flex flex-wrap items-center gap-2">
                    {action}
                  </div>
                )}
              </>
            )}
          </div>
          <div
            className="rise mt-auto max-lg:order-last max-lg:mt-6"
            style={{ "--i": 2 } as React.CSSProperties}
          >
            <Speed live={live} />
          </div>
        </div>
        <div className="relative grid min-h-0 place-items-center max-lg:-my-4">
          <Island
            mood={mood}
            mbps={mbps(down + up)}
            className="w-full max-w-96 lg:absolute lg:top-1/2 lg:left-1/2 lg:w-[112%] lg:max-w-[42rem] lg:-translate-x-1/2 lg:-translate-y-1/2"
          />
        </div>
        <Cards o={o} devices={devices} />
      </div>
    </section>
  )
}

/** The devices that matter most, one next to the other. */
function Devices({ o }: { o: Data }) {
  const [show, setShow] = useState<"now" | "today">("now")
  const devices = useQuery(queries.devices).data?.devices ?? NOBODY
  const today = useQuery(queries.usage(1)).data?.devices
  const amounts = new Map(
    show === "now"
      ? o.internet.top.map((u) => [u.ip, u.down + u.up])
      : today?.map((d) => [d.ip, d.down + d.up])
  )
  const doing = new Map(o.internet.top.map((u) => [u.ip, u.doing]))
  const total = [...amounts.values()].reduce((n, v) => n + v, 0)
  const rows = devices
    .map((device) => ({ device, amount: amounts.get(device.ip) ?? 0 }))
    .sort(
      (a, b) =>
        b.amount - a.amount ||
        Number(isOnline(b.device)) - Number(isOnline(a.device)) ||
        nameOf(a.device).localeCompare(nameOf(b.device))
    )
    .slice(0, 12)
  return (
    <section aria-label="Devices" className="grid grid-cols-1 gap-4">
      <div
        className={cn(
          room,
          "flex flex-wrap items-center justify-between gap-3"
        )}
      >
        <h2 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
          At home
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Segments
            label="Period"
            value={show}
            onChange={setShow}
            options={[
              ["now", "Right now"],
              ["today", "Today"],
            ]}
          />
          <DefaultRoute className="min-w-36" />
        </div>
      </div>
      {rows.length > 0 && (
        <Carousel
          label="Devices"
          cards={rows.map(({ device: d, amount }) => ({
            key: d.ip,
            name: nameOf(d),
            card: (
              <DeviceCard
                device={d}
                share={total ? amount / total : 0}
                doing={show === "now" ? doing.get(d.ip) : undefined}
                figure={
                  amount
                    ? show === "now"
                      ? `${mbps(amount).toFixed(1)} Mbps`
                      : bytes(amount)
                    : ""
                }
              >
                <RouteSelect device={d} className="min-w-0 flex-1" />
                <PauseMenu device={d} by="clash" round />
              </DeviceCard>
            ),
          }))}
        />
      )}
    </section>
  )
}

/** What was worth knowing today. */
function Today({ o }: { o: Data }) {
  const usage = useQuery(queries.usage(1)).data
  const devices = useQuery(queries.devices).data?.devices ?? NOBODY
  const names = new Map(devices.map((d) => [d.ip, d]))
  const top = usage?.devices.filter((d) => d.ip)[0]
  const busy = top && names.get(top.ip)
  const hours = usage?.points.filter((p) => isPast(p.t)) ?? []
  const peak = hours.reduce<(typeof hours)[number] | null>(
    (a, b) => (b.down + b.up > (a ? a.down + a.up : 0) ? b : a),
    null
  )
  const time = (t: number) =>
    new Date(t * 1000).toLocaleTimeString([], { hour: "numeric" })
  const site = usage?.sites.find((s) => s.name)
  const quick = o.nodes
    .filter((n) => n.alive !== false && n.history.at(-1))
    .sort((a, b) => a.history.at(-1)! - b.history.at(-1)!)[0]
  const fresh = devices.filter(isNew)[0]
  const event = o.events[0]
  const q = o.pihole.queries
  const stories: (Story | false | null | undefined)[] = [
    top && {
      key: "top",
      art: busy ? pictureOf(busy) : "devices",
      about: "Busiest device",
      figure: busy ? nameOf(busy) : top.name,
      text: `Used ${bytes(top.down + top.up)} today.`,
      to: `/common/devices/${top.ip}`,
    },
    !!q?.total && {
      key: "blocked",
      art: "filter",
      about: "Kept away",
      figure: `${count(q.blocked)} lookups`,
      text: `Pi-hole stopped ${q.percent_blocked.toFixed(0)}% of everything your devices asked for: ads, tracking and malware.`,
      to: "/pihole/activity",
    },
    fresh && {
      key: "new",
      art: pictureOf(fresh),
      about: "New at home",
      figure: nameOf(fresh),
      text: `${fresh.about?.what || "A device"} that wasn't here before.`,
      to: `/common/devices/${fresh.ip}`,
    },
    peak && {
      key: "peak",
      art: "lines",
      about: "Busiest hour",
      figure: `${time(peak.t)} – ${time(peak.t + 3600)}`,
      text: `${bytes(peak.down + peak.up)} went through in that hour.`,
      to: "/clash/traffic",
    },
    site && {
      key: "site",
      art: "routes",
      about: "Most used site",
      figure: site.name,
      text: `${bytes(site.down + site.up)} today.`,
      to: "/clash/traffic",
    },
    quick && {
      key: "node",
      art: "world",
      about: "Quickest node",
      figure: quick.name,
      text: `Answers in ${quick.history.at(-1)} ms.`,
      to: "/clash/nodes",
    },
    event && {
      key: "event",
      art: event.ok === false ? "shield" : "settings",
      about: ago(event.time),
      figure: event.ok === false ? "Something failed" : "Last event",
      text: event.text,
      to: "/clash/logs",
    },
  ]
  return (
    <div className={cn(room, "reveal")}>
      <Stories stories={stories.filter((s): s is Story => !!s)} />
    </div>
  )
}

const into = (to: string, label: string) => (
  <Button nativeButton={false} render={<Link to={to} />}>
    {label}
  </Button>
)

function Rooms({ o, onExit }: { o: Data; onExit: () => void }) {
  const lines = useQuery(queries.lines).data
  const up = o.nodes.filter((n) => n.alive !== false).length
  const works = (name: string) => {
    const c = o.containers.find((c) => c.name === name)
    return !!c && c.state === "running" && c.health !== "unhealthy"
  }
  const state = (name: string) => {
    const c = o.containers.find((c) => c.name === name)
    return (
      c?.error ??
      (c?.state === "running" && c.started
        ? `Started ${ago(Date.parse(c.started) / 1000)}`
        : (c?.state ?? "–"))
    )
  }
  const healthy = o.containers.every((c) => works(c.name))
  const working = lines?.lines.filter((l) => !l.error).length ?? 0
  const { seen } = o.exit
  const blocking = o.pihole.blocking?.blocking === "enabled"
  return (
    <div className={room}>
      <Stack
        cards={[
          {
            title: "VPN",
            art: "world",
            ok: o.clash.up && isHidden(o),
            value: o.clash.up ? (o.active ?? "None") : "Down",
            facts: [
              ["Exit", seen ? where(seen) : "–"],
              ["Your address", isHidden(o) ? "Hidden" : "Not hidden"],
              ["Nodes", `${up} of ${o.nodes.length} up`],
              ["Connections", count(o.connections)],
            ],
            actions: (
              <>
                {into("/clash", "Open Clash")}
                <Button variant="secondary" onClick={onExit}>
                  Exit
                </Button>
              </>
            ),
          },
          {
            title: "Filter",
            art: "shield",
            ok: o.pihole.up && blocking,
            value: o.pihole.up ? (blocking ? "On" : "Off") : "Down",
            facts: [
              ["Lookups", count(o.pihole.queries?.total)],
              ["Blocked", count(o.pihole.queries?.blocked)],
              [
                "Part",
                `${(o.pihole.queries?.percent_blocked ?? 0).toFixed(1)}%`,
              ],
            ],
            actions: into("/pihole", "Open Pi-hole"),
          },
          {
            title: "Network",
            art: "routes",
            ok: !lines || working === lines.lines.length,
            value: lines
              ? `${working} ${working === 1 ? "line" : "lines"}`
              : "–",
            facts: [
              ["Default route", targetName(o.default)],
              ["Slowest line", slowest(lines?.lines)],
              ["Usual ping", o.internet.usual ? `${o.internet.usual} ms` : "–"],
            ],
            actions: into("/common", "Open network"),
          },
          {
            title: "System",
            art: "settings",
            ok: healthy,
            value: healthy ? "Healthy" : "Look here",
            facts: [
              ["Clash", state("clash")],
              ["Pi-hole", state("pihole")],
              ["Warnings", `${count(o.problems.hour)} this hour`],
              ["Last event", o.events[0] ? ago(o.events[0].time) : "–"],
            ],
            actions: into("/settings", "Open settings"),
          },
        ]}
      />
    </div>
  )
}

/** Where the internet thinks this home is. */
function Outside({ o, onExit }: { o: Data; onExit: () => void }) {
  const { seen } = o.exit
  return (
    <Aurora
      above={isHidden(o) ? "Websites think you are in" : "Websites see you in"}
      title={seen ? where(seen) : "No idea yet"}
    >
      <Button variant="lime" onClick={onExit}>
        {isHidden(o) ? "Your address is hidden" : "Your address isn't hidden"}
      </Button>
      {into("/common/lookup", "Look up a site")}
    </Aurora>
  )
}

function slowest(lines: { name: string; delay: number | null }[] = []) {
  const worst = lines.reduce<(typeof lines)[number] | null>(
    (a, b) => ((b.delay ?? 0) > (a?.delay ?? 0) ? b : a),
    null
  )
  return worst ? `${worst.name}, ${worst.delay} ms` : "–"
}

function Overview() {
  const query = useQuery(queries.overview)
  const [exit, setExit] = useState(false)
  return (
    <Load query={query}>
      {(o) => (
        <>
          <Hero o={o} />
          <div className="relative isolate grid grid-cols-1 gap-20 pt-14 md:gap-28">
            <Cable />
            <Devices o={o} />
            <Today o={o} />
            <Rooms o={o} onExit={() => setExit(true)} />
            <Outside o={o} onExit={() => setExit(true)} />
          </div>
          <ExitDetails o={o} open={exit} onClose={() => setExit(false)} />
        </>
      )}
    </Load>
  )
}

export const Route = createFileRoute("/")({
  loader: load([
    queries.overview,
    queries.traffic,
    queries.routing,
    queries.usage(1),
    queries.devices,
    queries.lines,
  ]),
  component: Overview,
})

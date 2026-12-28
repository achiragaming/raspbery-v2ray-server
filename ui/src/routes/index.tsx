import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { ArrowUpRightIcon } from "@/components/icons"
import { useMemo, useState, type ReactNode } from "react"
import {
  buckets,
  DOWN,
  MiniArea,
  Ranking,
  Sparkline,
  UP,
  UsageChart,
  type History,
} from "@/components/charts"
import { ExitDetails } from "@/components/exit-details"
import { InternetStatus } from "@/components/internet-status"
import { LiveChart, type Sample } from "@/components/live-chart"
import { OptionSelect, targetOptions } from "@/components/option-select"
import {
  Blank,
  ChartPanel,
  Dot,
  Load,
  Page,
  Panel,
  surface,
} from "@/components/panel"
import { Rolling } from "@/components/rolling"
import { Segments } from "@/components/segments"
import { MiniBars, TwoWay } from "@/components/shapes"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Overview as Data } from "@/lib/api"
import { useQuery } from "@/lib/query"
import {
  ago,
  bytes,
  clock,
  count,
  isPast,
  mbps,
  targetName,
  when,
} from "@/lib/format"
import { cn } from "@/lib/utils"

const speed = (value = 0) => `${mbps(value).toFixed(1)} Mbps`
const overviewQueries = [
  queries.overview,
  queries.traffic,
  queries.routing,
  queries.usage(1),
  queries.devices,
  queries.pihole("history"),
]

const NONE: Sample[] = []

function Traffic() {
  const live = useQuery(queries.traffic).data ?? NONE
  const [days, setDays] = useState(0)
  const usage = useQuery({ ...queries.usage(days), enabled: days > 0 })
  const [down, up] = days
    ? (usage.data?.total ?? [0, 0])
    : (live.at(-1)?.slice(1) ?? [0, 0])
  const format = days ? bytes : speed
  return (
    <div className="relative">
      <ChartPanel
        figures={[
          {
            label: DOWN.name,
            color: DOWN.color,
            value: <Rolling key={days} value={down} format={format} />,
          },
          {
            label: UP.name,
            color: UP.color,
            value: <Rolling key={days} value={up} format={format} />,
          },
        ]}
      >
        <div className="mb-4 flex justify-end">
          <Segments
            label="Period"
            value={days}
            onChange={setDays}
            options={[
              [0, "Live"],
              [1, "Today"],
              [7, "7 days"],
              [30, "30 days"],
            ]}
          />
        </div>
        <div className="h-60">
          {days ? (
            <Load query={usage}>{(u) => <UsageChart points={u.points} />}</Load>
          ) : (
            <LiveChart data={live} />
          )}
        </div>
      </ChartPanel>
    </div>
  )
}

function Glance({
  to,
  title,
  value,
  badge,
  detail,
  children,
}: {
  to: string
  title: string
  value: ReactNode
  badge?: ReactNode
  detail?: ReactNode
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      className={cn(
        surface,
        "group h-56 transition-colors outline-none hover:border-ring/60 focus-visible:ring-3 focus-visible:ring-ring/50"
      )}
    >
      <div className="flex items-start justify-between px-6 pt-5">
        <div className="grid min-w-0 gap-1">
          <h2 className="text-[13px] text-muted-foreground">{title}</h2>
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="truncate text-2xl font-semibold tracking-tight tabular-nums">
              {value}
            </span>
            {badge && <Badge>{badge}</Badge>}
          </div>
          <span className="h-5 truncate text-[13px] text-muted-foreground tabular-nums">
            {detail}
          </span>
        </div>
        <ArrowUpRightIcon
          className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
          aria-hidden
        />
      </div>
      <div className="mt-auto h-24">{children}</div>
    </Link>
  )
}

function Glances({ o }: { o: Data }) {
  const usage = useQuery(queries.usage(1)).data
  const history = useQuery(
    queries.pihole<{ history: History }>("history", 60000)
  ).data?.history
  const lookups = useMemo(
    () => buckets(history ?? [], 1).map((b) => b.total),
    [history]
  )
  const node = o.nodes.find((n) => n.name === o.active)
  const ms = node?.history.at(-1)
  const today = usage?.points.filter((p) => isPast(p.t)) ?? []
  const limit = (usage?.plan.gb ?? 0) * 1e9
  return (
    <div className="grid gap-6 md:grid-cols-3">
      <Glance
        to="/clash/nodes"
        title="VPN exit"
        value={o.clash.up ? (o.active ?? "None") : "Clash is down"}
        badge={ms ? `${ms} ms` : undefined}
        detail={`${count(o.connections)} connections`}
      >
        <MiniArea
          values={node?.history ?? []}
          label="Latency"
          className="size-full"
        />
      </Glance>
      <Glance
        to="/pihole"
        title="DNS queries, 24 hours"
        value={o.pihole.up ? count(o.pihole.queries?.total) : "Pi-hole is down"}
        badge={
          o.pihole.queries
            ? `${o.pihole.queries.percent_blocked.toFixed(1)}% blocked`
            : undefined
        }
        detail={
          o.pihole.blocking?.blocking === "enabled"
            ? `${count(o.pihole.queries?.blocked)} blocked`
            : "Blocking is off"
        }
      >
        <MiniBars values={lookups} label="Queries by half hour" />
      </Glance>
      <Glance
        to="/clash"
        title="Used today"
        value={bytes((usage?.total[0] ?? 0) + (usage?.total[1] ?? 0))}
        badge={
          limit
            ? `${(((usage?.plan_used ?? 0) / limit) * 100).toFixed(0)}% of plan`
            : undefined
        }
        detail={usage && `${bytes(usage.plan_used)} this month`}
      >
        <TwoWay points={today} />
      </Glance>
    </div>
  )
}

const row = "flex h-14 items-center gap-3 px-6 text-sm"
const more = (to: string, label: string) => (
  <Button variant="outline" nativeButton={false} render={<Link to={to} />}>
    {label}
  </Button>
)

function DevicesToday() {
  const usage = useQuery(queries.usage(1)).data
  const known = useQuery(queries.devices).data?.devices
  const navigate = useNavigate()
  const names = new Map(known?.map((d) => [d.ip, d.name || d.ip]))
  const rows = (usage?.devices ?? [])
    .filter((d) => d.ip && d.down + d.up > 0)
    .slice(0, 6)
    .map((d) => ({
      id: d.ip,
      name: names.get(d.ip) ?? d.ip,
      count: d.down + d.up,
    }))
  return (
    <Panel
      title="Devices today"
      flush
      actions={more("/clash/devices", "All devices")}
    >
      {rows.length ? (
        <Ranking
          rows={rows}
          format={bytes}
          onPick={(r) =>
            void navigate({ to: "/pihole/devices/$ip", params: { ip: r.id! } })
          }
        />
      ) : (
        <Blank>No traffic yet</Blank>
      )}
    </Panel>
  )
}

function Overview() {
  const query = useQuery(queries.overview)
  const routing = useQuery(queries.routing)
  const run = useAction()
  return (
    <Page
      title="Overview"
      actions={
        routing.data && (
          <>
            <span className="text-sm text-muted-foreground">Default route</span>
            <OptionSelect
              label="Default route"
              className="min-w-40"
              value={routing.data.default}
              options={targetOptions(
                routing.data.targets.filter((t) => t !== "REJECT")
              )}
              onChange={(target) =>
                run.mutate({
                  path: "/default",
                  body: { target },
                  done: `Default route is ${targetName(target)}`,
                })
              }
            />
          </>
        )
      }
    >
      <Load query={query}>
        {(o) => (
          <>
            {o.sync_error && (
              <p className="rounded-2xl border border-destructive/40 bg-card px-6 py-4 text-sm text-destructive">
                {o.sync_error}
              </p>
            )}
            <InternetStatus o={o} />
            <ExitDetails o={o} />
            <Traffic />
            <Glances o={o} />
            <div className="grid gap-6 lg:grid-cols-2">
              <Panel
                title="Nodes"
                flush
                actions={more("/clash/nodes", "All nodes")}
              >
                <ul className="divide-y border-t">
                  {o.nodes.map((n) => {
                    const ms = n.history.at(-1)
                    return (
                      <li key={n.name} className={row}>
                        <Dot ok={n.alive} />
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span className="truncate">{n.name}</span>
                          {n.name === o.active && (
                            <Badge variant="secondary">Active</Badge>
                          )}
                        </span>
                        <Sparkline
                          values={n.history}
                          label={`Latency of ${n.name}`}
                        />
                        <span className="w-16 text-right tabular-nums">
                          {ms ? `${ms} ms` : n.alive === false ? "Down" : "–"}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </Panel>
              <DevicesToday />
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <Panel title="Events" flush>
                {o.events.length === 0 ? (
                  <Blank>None yet</Blank>
                ) : (
                  <ul className="h-72 divide-y overflow-y-auto border-t">
                    {o.events.map((e, i) => (
                      <li
                        key={`${e.time}-${i}`}
                        className="flex min-h-12 items-center gap-3 px-6 py-2 text-sm"
                      >
                        <Dot ok={e.ok} />
                        <span className="min-w-0 flex-1 break-words">
                          {e.text}
                        </span>
                        <time className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
                          {when(e.time)}
                        </time>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
              <Panel
                title="Containers"
                flush
                actions={more("/clash/logs", "Logs")}
              >
                <ul className="divide-y border-t">
                  {o.containers.map((c) => (
                    <li key={c.name} className={row}>
                      <Dot
                        ok={c.state === "running" && c.health !== "unhealthy"}
                      />
                      <span className="flex-1">
                        {c.name === "pihole" ? "Pi-hole" : "Clash"}
                      </span>
                      <span className="text-muted-foreground">
                        {c.error ??
                          (c.state === "running" && c.started
                            ? `Started ${ago(Date.parse(c.started) / 1000)}`
                            : c.state)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="flex h-12 items-center justify-between border-t px-6 text-sm">
                  <span>Clash warnings</span>
                  <span className="text-[13px] text-muted-foreground tabular-nums">
                    {count(o.problems.hour)} in the last hour
                  </span>
                </div>
                <ul className="h-32 overflow-y-auto border-t py-2">
                  {o.problems.recent.map((p, i) => (
                    <li
                      key={`${p.time}-${i}`}
                      className="flex gap-4 px-6 py-1.5 font-mono text-xs leading-5"
                    >
                      <time className="shrink-0 text-muted-foreground">
                        {clock(p.time)}
                      </time>
                      <span className="min-w-0 break-words">{p.text}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
            </div>
          </>
        )}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/")({
  loader: load(overviewQueries),
  component: Overview,
})

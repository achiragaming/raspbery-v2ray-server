import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useState, type ReactNode } from "react"
import {
  LookupChart,
  Ranking,
  type History as Points,
} from "@/components/charts"
import { Blank, ChartPanel, Load, Panel } from "@/components/panel"
import { Segments } from "@/components/segments"
import { Donut } from "@/components/shapes"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { params, queries, useAction, type Blocking } from "@/lib/api"
import { ago, count } from "@/lib/format"

const RANGES: [string, string][] = [
  ["1", "24 hours"],
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
]
const HOUR = 3600
const LIVE = 60_000

type Domains = { domains: { domain: string; count: number }[] }
type Clients = { clients: { ip: string; name: string; count: number }[] }
type History = { history: Points }
type Summary = {
  queries: {
    total: number
    blocked: number
    percent_blocked: number
    forwarded: number
    cached: number
    unique_domains: number
  }
  clients: { active: number; total: number }
  gravity: { domains_being_blocked: number; last_update: number }
}
type LongSummary = {
  sum_queries: number
  sum_blocked: number
  percent_blocked: number
  total_clients: number
}

const useDns = <T,>(path: string) => useQuery(queries.pihole<T>(path, LIVE))

/** The end is rounded to the hour, so the address and with it the cached answer stays the same for a while. */
function range(days: string) {
  const until = Math.ceil(Date.now() / 1000 / HOUR) * HOUR
  return { from: until - Number(days) * 24 * HOUR, until }
}

/** What the page shows when it opens. */
const FIRST = [
  "dns/blocking",
  "stats/summary",
  "history",
  "stats/top_domains?count=8",
  "stats/top_domains?blocked=true&count=8",
  "stats/top_clients?count=8",
  "stats/top_clients?blocked=true&count=8",
  "stats/query_types",
  "stats/upstreams",
]
const activityQueries = FIRST.map((path) => queries.pihole(path))

function BlockingControl() {
  const query = useQuery(queries.pihole<Blocking>("dns/blocking", 5000))
  const { mutate, isPending } = useAction()
  const set = (blocking: boolean, minutes?: number) =>
    mutate({
      path: "/pihole/dns/blocking",
      body: { blocking, timer: minutes ? minutes * 60 : null },
    })
  if (!query.data) return null
  if (query.data.blocking !== "enabled") {
    const left = query.data.timer
      ? ` (${Math.ceil(query.data.timer / 60)} min left)`
      : ""
    return (
      <Button disabled={isPending} onClick={() => set(true)}>
        Resume blocking{left}
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" disabled={isPending} />}
      >
        Pause blocking
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        {[5, 30, 60, 240].map((m) => (
          <DropdownMenuItem key={m} onClick={() => set(false, m)}>
            {m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? "s" : ""}`}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onClick={() => set(false)}>
          Indefinitely
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Totals({ days, children }: { days: string; children: ReactNode }) {
  const now = useDns<Summary>("stats/summary")
  const past = useQuery({
    ...queries.pihole<LongSummary>(
      `stats/database/summary?${params(range(days))}`
    ),
    enabled: days !== "1",
  })
  const s = now.data
  const long = days === "1" ? null : past.data
  return (
    <ChartPanel
      figures={[
        {
          label: "Queries",
          color: "var(--chart-1)",
          value: count(long?.sum_queries ?? s?.queries.total),
          detail: long
            ? ""
            : `${count(s?.queries.unique_domains)} unique domains`,
        },
        {
          label: "Blocked",
          color: "var(--chart-3)",
          value: `${(long?.percent_blocked ?? s?.queries.percent_blocked ?? 0).toFixed(1)}%`,
          detail: `${count(long?.sum_blocked ?? s?.queries.blocked)} queries`,
        },
        {
          label: "Devices",
          value: count(long?.total_clients ?? s?.clients.active),
          detail: long ? "" : `${count(s?.queries.cached)} answered from cache`,
        },
        {
          label: "Domains on lists",
          value: count(s?.gravity.domains_being_blocked),
          detail: s && `Updated ${ago(s.gravity.last_update)}`,
        },
      ]}
    >
      {children}
    </ChartPanel>
  )
}

function Top<T>({
  title,
  path,
  rows,
  round,
}: {
  round?: boolean
  title: string
  path: string
  rows: (data: T) => { name: string; count: number }[]
}) {
  const query = useDns<T>(path)
  return (
    <Panel title={title} flush>
      <Load query={query}>
        {(data) => {
          const list = rows(data).filter((r) => r.count > 0)
          if (!list.length) return <Blank>No data</Blank>
          return round ? (
            <Donut rows={list} label="Queries" format={count} />
          ) : (
            <Ranking rows={list} />
          )
        }}
      </Load>
    </Panel>
  )
}

function DnsActivity() {
  const [days, setDays] = useState("1")
  const live = days === "1"
  const span = params(range(days))
  const db = live ? "" : "database/"
  const at = (path: string, extra: Record<string, string> = {}) => {
    const query = [params(extra), live ? "" : span].filter(Boolean).join("&")
    return query ? `${path}?${query}` : path
  }
  const history = useDns<History>(live ? "history" : at("history/database"))
  const domains = (d: Domains) =>
    d.domains.map((x) => ({ name: x.domain, count: x.count }))
  const clients = (d: Clients) =>
    d.clients.map((x) => ({ name: x.name || x.ip, count: x.count }))
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold tracking-tight">
          Activity
        </h2>
        <Segments
          label="Period"
          value={days}
          onChange={setDays}
          options={RANGES}
        />
        <BlockingControl />
      </div>
      <Totals days={days}>
        <div className="h-60">
          <Load query={history}>
            {(h) => <LookupChart history={h.history} days={Number(days)} />}
          </Load>
        </div>
      </Totals>
      <div className="grid gap-6 lg:grid-cols-2">
        <Top
          title="Top domains"
          path={at(`stats/${db}top_domains`, { count: "8" })}
          rows={domains}
        />
        <Top
          title="Top blocked domains"
          path={at(`stats/${db}top_domains`, { blocked: "true", count: "8" })}
          rows={domains}
        />
        <Top
          title="Top devices"
          path={at(`stats/${db}top_clients`, { count: "8" })}
          rows={clients}
        />
        <Top
          title="Most blocked devices"
          path={at(`stats/${db}top_clients`, { blocked: "true", count: "8" })}
          rows={clients}
        />
        <Top<{ types: Record<string, number> }>
          title="Query types"
          round
          path={at(`stats/${db}query_types`)}
          rows={(d) =>
            Object.entries(d.types)
              .map(([name, count]) => ({ name, count }))
              .sort((a, b) => b.count - a.count)
          }
        />
        <Top<{ upstreams: { name: string; ip: string; count: number }[] }>
          title="Answered by"
          round
          path={at(`stats/${db}upstreams`)}
          rows={(d) =>
            d.upstreams
              .map((u) => ({
                name:
                  { cache: "Pi-hole cache", blocklist: "Block lists" }[u.ip] ??
                  "Clash",
                count: u.count,
              }))
              .sort((a, b) => b.count - a.count)
          }
        />
      </div>
    </>
  )
}

export const Route = createFileRoute("/pihole/")({
  loader: load(activityQueries),
  component: DnsActivity,
})

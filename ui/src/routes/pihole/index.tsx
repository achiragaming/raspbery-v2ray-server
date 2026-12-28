import { createFileRoute } from "@tanstack/react-router"
import { CornerArt } from "@/components/art"
import { BlockingControl, blockingQuery } from "@/components/blocking-control"
import { Door, Dot, Page, Tile } from "@/components/panel"
import { Rolling } from "@/components/rolling"
import { MiniBars, Ring } from "@/components/shapes"
import {
  queries,
  type DnsClient,
  type DnsList,
  type DomainRule,
  type Lookup,
} from "@/lib/api"
import { ago, count, isBlocked, many } from "@/lib/format"
import { load } from "@/lib/load"
import { SECTIONS } from "@/lib/nav"
import { useQuery } from "@/lib/query"

const icons = new Map(
  SECTIONS.flatMap((s) => s.pages.map((p) => [p.to, p.icon] as const))
)
const summary = queries.pihole<{
  queries: {
    total: number
    blocked: number
    percent_blocked: number
    unique_domains: number
  }
  gravity: { domains_being_blocked: number; last_update: number }
}>("stats/summary", 5000)
const history = queries.pihole<{
  history: { timestamp: number; total: number }[]
}>("history", 60_000)
const newest = queries.pihole<{ queries: Lookup[] }>(
  "queries?length=5&start=0",
  5000
)
const lists = queries.pihole<{ lists: DnsList[] }>("lists")
const domains = queries.pihole<{ domains: DomainRule[] }>("domains")
const clients = queries.pihole<{ clients: DnsClient[] }>("clients")
const leases = queries.pihole<{ leases: unknown[] }>("dhcp/leases", 10_000)
const messages = queries.pihole<{ messages: unknown[] }>(
  "info/messages",
  30_000
)
const records = queries.pihole<{
  config: { dns: { hosts: string[]; cnameRecords: string[] } }
}>("config/dns")

const BARS = 32

function Pihole() {
  const s = useQuery(summary).data
  const points = useQuery(history).data?.history ?? []
  const log = useQuery(newest).data?.queries
  const all = useQuery(lists).data?.lists
  const rules = useQuery(domains).data?.domains
  const known = useQuery(clients).data?.clients
  const leased = useQuery(leases).data?.leases
  const notes = useQuery(messages).data?.messages
  const dns = useQuery(records).data?.config.dns
  const on = useQuery(blockingQuery).data?.blocking !== "disabled"
  const size = Math.max(1, Math.ceil(points.length / BARS))
  const bars = Array.from({ length: BARS }, (_, i) =>
    points.slice(i * size, (i + 1) * size).reduce((n, p) => n + p.total, 0)
  )
  const failed = all?.filter((l) => l.enabled && l.status > 2).length
  const denied = rules?.filter((r) => r.type === "deny").length ?? 0
  const doors: [to: string, title: string, detail?: string][] = [
    [
      "/pihole/clients",
      "Clients and groups",
      known && many(known.length, "client"),
    ],
    [
      "/pihole/records",
      "Local records",
      dns && many(dns.hosts.length + dns.cnameRecords.length, "name"),
    ],
    ["/pihole/dhcp", "DHCP", leased && many(leased.length, "lease")],
    ["/pihole/internal", "Internal network", "What this machine itself uses"],
    ["/pihole/logs", "Logs", "DNS, DHCP and Pi-hole"],
    [
      "/pihole/tools",
      "Tools",
      notes && (notes.length ? many(notes.length, "problem") : "All well"),
    ],
    ["/pihole/settings", "Settings", "DNS, time, database"],
  ]
  return (
    <Page title="Pi-hole" actions={<BlockingControl />}>
      <div className="grid gap-3 lg:grid-cols-4">
        <Tile
          to="/pihole/activity"
          title="Lookups in 24 hours"
          className="min-h-92 lg:col-span-2"
          value={<Rolling value={s?.queries.total ?? 0} format={count} />}
          detail={s && `${count(s.queries.unique_domains)} different domains`}
        >
          <div className="mb-6 flex items-center gap-4">
            <Ring
              part={(s?.queries.percent_blocked ?? 0) / 100}
              size={64}
              color="var(--chart-3)"
            >
              {Math.round(s?.queries.percent_blocked ?? 0)}%
            </Ring>
            <span className="grid text-sm">
              <span className="font-medium tabular-nums">
                {count(s?.queries.blocked ?? 0)} blocked
              </span>
              <span className="text-[13px] text-muted-foreground">
                {on ? "Ads, tracking and malware" : "Blocking is paused"}
              </span>
            </span>
          </div>
          <div className="h-24">
            <MiniBars values={bars} label="Lookups in the last 24 hours" />
          </div>
        </Tile>
        <Tile
          to="/pihole/lists"
          title="Lists"
          className="lg:col-span-2"
          value={
            <Rolling
              value={s?.gravity.domains_being_blocked ?? 0}
              format={count}
            />
          }
          detail={
            all &&
            s &&
            `${all.filter((l) => l.enabled).length} of ${all.length} on, updated ${ago(s.gravity.last_update)}`
          }
          art={
            <CornerArt
              name="filter"
              className="lg:right-6 lg:bottom-4 lg:size-68"
            />
          }
        >
          {!!failed && (
            <span className="flex items-center gap-2 text-[13px]">
              <Dot ok={false} />
              {many(failed, "list")} couldn't be downloaded
            </span>
          )}
        </Tile>
        <Tile
          to="/pihole/queries"
          title="Query log"
          className="min-h-72 lg:col-span-2"
        >
          <ul className="grid gap-1.5 text-sm">
            {(log ?? Array<undefined>(5).fill(undefined)).map((q, i) => (
              <li key={q?.id ?? i} className="flex h-8 items-center gap-3">
                <Dot ok={q ? !isBlocked(q.status) : null} />
                <span className="min-w-0 flex-1 truncate">{q?.domain}</span>
                <span className="max-w-32 truncate text-[13px] text-muted-foreground">
                  {q && (q.client.name || q.client.ip)}
                </span>
              </li>
            ))}
          </ul>
        </Tile>
        <Tile
          to="/pihole/domains"
          title="Domains"
          className="lg:col-span-2"
          value={
            rules && (rules.length ? many(rules.length, "rule") : "No rules")
          }
          detail={
            rules && `${denied} blocked, ${rules.length - denied} allowed`
          }
          art={<CornerArt name="shield" />}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {doors.map(([to, title, detail]) => (
          <Door
            key={to}
            to={to}
            icon={icons.get(to)!}
            title={title}
            detail={detail ?? ""}
            on={to === "/pihole/tools" && !!notes?.length}
          />
        ))}
      </div>
    </Page>
  )
}

export const Route = createFileRoute("/pihole/")({
  loader: load([
    blockingQuery,
    summary,
    history,
    newest,
    lists,
    domains,
    clients,
    leases,
    messages,
    records,
  ]),
  component: Pihole,
})

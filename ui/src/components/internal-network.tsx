import { Link } from "@tanstack/react-router"
import { useCallback, useMemo, useState } from "react"
import { DataTable, type Column } from "@/components/data-table"
import {
  GlobeIcon,
  LibraryIcon,
  ListIcon,
  SearchIcon,
  type Icon,
} from "@/components/icons"
import { LogView, type LogFilter } from "@/components/log-view"
import { OptionSelect } from "@/components/option-select"
import { Dot, Load, Panel } from "@/components/panel"
import { queries, type Connection, type Device, type DnsList } from "@/lib/api"
import { ago, bytes, pathName } from "@/lib/format"
import { USES, useInternal, type Use } from "@/lib/internal"
import {
  clashLines,
  dnsLines,
  tunnelLines,
  type Entry,
  type Line,
} from "@/lib/logs"
import { useQuery } from "@/lib/query"

const NONE: Device[] = []
const lists = queries.pihole<{ lists: DnsList[] }>("lists")

export const internalQueries = [
  queries.connections,
  queries.system,
  queries.tunnel,
  queries.routing,
  queries.ruleSets,
  queries.listsUpdate,
  queries.devices,
  lists,
]

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`

const target = (c: Connection) => `${c.host ?? c.ip}:${c.port}`

function useOpen() {
  const query = useQuery(queries.connections)
  const purpose = useInternal()
  const open = useMemo(
    () =>
      (query.data?.connections ?? []).flatMap((c) => {
        const use = purpose(c.device, target(c))
        return use ? [{ ...c, use }] : []
      }),
    [query.data, purpose]
  )
  return { query, open }
}

function InUse({ only }: { only: Use[] }) {
  const { open } = useOpen()
  const tunnel = useQuery(queries.tunnel).data
  const updating = useQuery(queries.listsUpdate).data?.state === "running"
  const blockLists = useQuery(lists).data?.lists.filter((l) => l.enabled)
  const ruleSets = Object.values(useQuery(queries.ruleSets).data ?? {})
  const servers = useQuery(queries.system).data?.rules.filter(
    (r) => r.what === "DNS server"
  )
  const newest = Math.max(0, ...(blockLists ?? []).map((l) => l.date_updated))
  const newestSet = Math.max(
    0,
    ...ruleSets.map((r) => Date.parse(r.updatedAt) / 1000)
  )
  const rows: Record<
    Use,
    { icon: Icon; to: string; text: string; ok: boolean | null }
  > = {
    tunnel: {
      icon: GlobeIcon,
      to: "/settings/remote",
      text: !tunnel?.on
        ? "Off"
        : tunnel.connected
          ? (tunnel.address?.replace("https://", "") ?? "Connected")
          : "Connecting",
      ok: tunnel?.on ? tunnel.connected : null,
    },
    lists: {
      icon: ListIcon,
      to: "/pihole/lists",
      text: updating
        ? "Updating now"
        : newest
          ? `${counted(blockLists!.length, "list")}, updated ${ago(newest)}`
          : "No lists yet",
      ok: updating || newest > 0 || null,
    },
    dns: {
      icon: SearchIcon,
      to: "/clash/settings",
      text:
        servers?.map((r) => r.value.replace("/32", "")).join(", ") || "None",
      ok: !!servers?.length || null,
    },
    rules: {
      icon: LibraryIcon,
      to: "/clash/rule-sets",
      text: ruleSets.length
        ? `${counted(ruleSets.length, "rule set")}, updated ${ago(newestSet)}`
        : "No rule sets",
      ok: ruleSets.length > 0 || null,
    },
  }
  return (
    <Panel title="Using the internal network" flush>
      <ul className="divide-y border-t">
        {only.map((use) => {
          const { icon: Icon, to, text, ok } = rows[use]
          const mine = open.filter((c) => c.use === use)
          const sum = mine.reduce((n, c) => n + c.down + c.up, 0)
          return (
            <li key={use}>
              <Link
                to={to}
                className="flex items-center gap-4 px-6 py-4 outline-none hover:bg-muted/40 focus-visible:bg-muted/40"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-background">
                  <Icon className="size-5" />
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {USES[use]}
                    <Dot ok={ok} />
                  </span>
                  <span className="truncate text-[13px] text-muted-foreground">
                    {text}
                  </span>
                </span>
                <span className="grid shrink-0 justify-items-end gap-0.5 text-sm tabular-nums">
                  {mine.length} open
                  <span className="text-[13px] text-muted-foreground">
                    {bytes(sum)}
                  </span>
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

type Open = Connection & { use: Use }
const rowId = (c: Open) => c.id
const WIDTHS = [0, 200, 180, 92, 92, 100]
const DROP = ["start", "up", "down", "path", "use"]
const COLUMNS: Column<Open>[] = [
  {
    id: "host",
    header: "Destination",
    accessorFn: target,
    cell: ({ row: { original: c } }) => (
      <div className="truncate" title={target(c)}>
        {c.host ?? c.ip}
        <span className="text-muted-foreground">:{c.port}</span>
      </div>
    ),
  },
  { id: "use", header: "For", accessorFn: (c) => USES[c.use] },
  { id: "path", header: "Route", accessorFn: (c) => pathName(c.path) },
  {
    accessorKey: "down",
    header: "Down",
    cell: ({ row }) => (
      <span className="tabular-nums">{bytes(row.original.down)}</span>
    ),
  },
  {
    accessorKey: "up",
    header: "Up",
    cell: ({ row }) => (
      <span className="tabular-nums">{bytes(row.original.up)}</span>
    ),
  },
  {
    accessorKey: "start",
    header: "Opened",
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {ago(Date.parse(row.original.start) / 1000)}
      </span>
    ),
  },
]

function OpenNow({ only }: { only: Use[] }) {
  const { query, open } = useOpen()
  return (
    <Panel title="Open connections" flush>
      <Load query={query}>
        {() => (
          <DataTable
            data={open.filter((c) => only.includes(c.use))}
            columns={COLUMNS}
            rowId={rowId}
            widths={WIDTHS}
            drop={DROP}
            empty="Nothing is open right now"
          />
        )}
      </Load>
    </Panel>
  )
}

/** The machine's own part of Clash's log. */
function RouteLog({ only, source }: { only: Use[]; source?: React.ReactNode }) {
  const devices = useQuery(queries.devices).data?.devices ?? NONE
  const system = useQuery(queries.system).data
  const purpose = useInternal()
  const filters = useMemo<LogFilter[]>(() => {
    const is = (use: Use) => (l: Line) => purpose(l.who, l.text) === use
    return [
      ["All", (l) => only.some((use) => is(use)(l))],
      ...only.map((use): LogFilter => [USES[use].split(" and ")[0], is(use)]),
    ]
  }, [only, purpose])
  const lines = useCallback(
    (d: { text: string }) => clashLines(d.text, devices, system?.pihole_ip),
    [devices, system]
  )
  return (
    <LogView
      query={useQuery(queries.logs("clash"))}
      lines={lines}
      filters={filters}
      file="internal-network"
      source={source}
    />
  )
}

const TUNNEL: LogFilter[] = [
  ["All", () => true],
  ["Problems", (l) => l.tone !== "plain"],
]
const readTunnel = (d: { text: string }) => tunnelLines(d.text)

function TunnelLog({ source }: { source: React.ReactNode }) {
  return (
    <LogView
      query={useQuery(queries.logs("gateway-tunnel"))}
      lines={readTunnel}
      filters={TUNNEL}
      file="cloudflare-tunnel"
      source={source}
    />
  )
}

/** What Pi-hole, the tunnel and Clash looked up. */
const LOOKUPS: LogFilter[] = [
  ["All", (l) => l.who === "Pi-hole" || l.who === "Clash"],
]

function LookupLog({ source }: { source: React.ReactNode }) {
  const devices = useQuery(queries.devices).data?.devices ?? NONE
  const system = useQuery(queries.system).data
  const lines = useCallback(
    (d: { log: Entry[] }) => dnsLines(d.log, devices, system),
    [devices, system]
  )
  return (
    <LogView
      query={useQuery(queries.piholeLog("dnsmasq"))}
      lines={lines}
      filters={LOOKUPS}
      file="internal-lookups"
      source={source}
    />
  )
}

const ALL: Use[] = ["tunnel", "lists", "dns", "rules"]
const PIHOLE: Use[] = ["tunnel", "lists"]

export function InternalNetwork({ by }: { by: "clash" | "pihole" }) {
  const only = by === "clash" ? ALL : PIHOLE
  const tunnel = useQuery(queries.tunnel).data?.on
  const [picked, setLog] = useState("routes")
  const log = picked === "tunnel" && !tunnel ? "routes" : picked
  const source = by === "pihole" && (
    <OptionSelect
      label="Log"
      className="w-44"
      value={log}
      onChange={setLog}
      options={[
        { value: "routes", label: "Connections" },
        { value: "lookups", label: "Lookups" },
        ...(tunnel ? [{ value: "tunnel", label: "Cloudflare tunnel" }] : []),
      ]}
    />
  )
  return (
    <>
      <InUse only={only} />
      <OpenNow only={only} />
      {log === "lookups" ? (
        <LookupLog source={source} />
      ) : log === "tunnel" ? (
        <TunnelLog source={source} />
      ) : (
        <RouteLog only={only} source={source} />
      )}
    </>
  )
}

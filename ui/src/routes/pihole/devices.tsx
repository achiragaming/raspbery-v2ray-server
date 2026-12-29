import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { ChevronRightIcon } from "@/components/icons"
import { useMemo, useState } from "react"
import { Sparkline } from "@/components/charts"
import { Blank, Load, Panel } from "@/components/panel"
import { Input } from "@/components/ui/input"
import { useGroupsOf } from "@/components/device-groups"
import { heldBy, nameOf } from "@/components/device-about"
import { PauseMenu } from "@/components/pause-menu"
import { queries } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { count } from "@/lib/format"

type Clients = { clients: { ip: string; count: number }[] }
type PerClient = {
  clients: Record<string, { name: string | null; total: number }>
  history: { data: Record<string, number> }[]
}

const LIVE = 30_000
const blockedTop = queries.pihole<Clients>(
  "stats/top_clients?blocked=true&count=200",
  LIVE
)
const allTop = queries.pihole<Clients>("stats/top_clients?count=200", LIVE)
const history = queries.pihole<PerClient>("history/clients?N=200", LIVE)
const deviceListQueries = [
  queries.devices,
  queries.deviceGroups,
  blockedTop,
  allTop,
  history,
]

const tally = (c?: Clients) => new Map(c?.clients.map((x) => [x.ip, x.count]))

function PiholeDevices() {
  const devices = useQuery(queries.devices)
  const all = useQuery(allTop).data
  const blocked = useQuery(blockedTop).data
  const perHour = useQuery(history).data
  const [search, setSearch] = useState("")
  const navigate = useNavigate()
  const groupsOf = useGroupsOf()
  const rows = useMemo(() => {
    const [total, stopped] = [tally(all), tally(blocked)]
    return (devices.data?.devices ?? [])
      .map((d) => ({
        ...d,
        label: nameOf(d),
        held: heldBy(d),
        total: total.get(d.ip) ?? 0,
        stopped: stopped.get(d.ip) ?? 0,
        shape: (perHour?.history ?? []).map((h) => h.data[d.ip] ?? 0),
      }))
      .sort((a, b) => b.total - a.total)
  }, [devices.data, all, blocked, perHour])
  const found = rows.filter((r) =>
    `${r.label} ${r.ip} ${r.mac ?? ""} ${groupsOf(r.ip) ?? ""}`
      .toLowerCase()
      .includes(search.toLowerCase())
  )
  return (
    <Panel
      title="Devices"
      detail="Last 24 hours"
      flush
      actions={
        <Input
          className="w-48"
          placeholder="Filter"
          aria-label="Filter devices"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      }
    >
      <Load query={devices}>
        {(d) =>
          found.length ? (
            <ul className="@container divide-y border-t">
              {found.map((r) => (
                <li key={r.ip} className="flex items-center pr-4 @lg:pr-6">
                  <button
                    type="button"
                    className="group flex h-16 min-w-0 flex-1 items-center gap-4 px-4 text-left text-sm transition-colors outline-none hover:bg-muted/40 focus-visible:bg-muted/60 @lg:px-6"
                    onClick={() =>
                      void navigate({
                        to: "/pihole/devices/$ip",
                        params: { ip: r.ip },
                      })
                    }
                  >
                    <span className="grid min-w-0 flex-1 grid-cols-1">
                      <span className="truncate font-medium">{r.label}</span>
                      <span className="truncate text-[13px] text-muted-foreground tabular-nums">
                        {r.held[0] ?? r.ip}
                        <span className="@lg:hidden">
                          {" · "}
                          {count(r.total)} queries
                        </span>
                      </span>
                    </span>
                    <span
                      className="w-40 truncate text-muted-foreground @max-4xl:hidden"
                      title={groupsOf(r.ip)}
                    >
                      {groupsOf(r.ip)}
                    </span>
                    <span className="@max-2xl:hidden">
                      <Sparkline
                        values={r.total ? r.shape : []}
                        label={`Queries from ${r.label}`}
                      />
                    </span>
                    <span className="grid w-20 text-right tabular-nums @max-lg:hidden">
                      <span>{count(r.total)}</span>
                      <span className="text-[13px] text-muted-foreground">
                        queries
                      </span>
                    </span>
                    <span className="grid w-16 text-right tabular-nums">
                      <span>
                        {r.total
                          ? `${((r.stopped / r.total) * 100).toFixed(0)}%`
                          : "–"}
                      </span>
                      <span className="text-[13px] text-muted-foreground">
                        blocked
                      </span>
                    </span>
                    <ChevronRightIcon
                      className="size-4 text-muted-foreground transition-colors group-hover:text-foreground"
                      aria-hidden
                    />
                  </button>
                  <PauseMenu device={r} by="pihole" small />
                </li>
              ))}
            </ul>
          ) : (
            <Blank>
              {search ? "No matches" : (d.error ?? "No devices seen yet")}
            </Blank>
          )
        }
      </Load>
    </Panel>
  )
}

export const Route = createFileRoute("/pihole/devices")({
  loader: load(deviceListQueries),
  component: PiholeDevices,
})

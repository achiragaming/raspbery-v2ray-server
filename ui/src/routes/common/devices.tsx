import { createFileRoute, Link } from "@tanstack/react-router"
import { useMemo, useState } from "react"
import { Art } from "@/components/art"
import { DeviceCard } from "@/components/device-card"
import {
  heldBy,
  isOnline,
  nameOf,
  pictureOf,
  RenameDevice,
  useDevice,
} from "@/components/device-about"
import { useGroupsOf } from "@/components/device-groups"
import { ExpandIcon } from "@/components/icons"
import { Blank, Load, Page } from "@/components/panel"
import { PauseMenu } from "@/components/pause-menu"
import { RouteSelect } from "@/components/route-select"
import { RowMenu } from "@/components/row-menu"
import { Segments } from "@/components/segments"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Wall } from "@/components/wall"
import { queries, type Device } from "@/lib/api"
import { bytes, count } from "@/lib/format"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

type Clients = { clients: { ip: string; count: number }[] }
type Show = "all" | "online" | "held"

const LIVE = 30_000
const blockedTop = queries.pihole<Clients>(
  "stats/top_clients?blocked=true&count=200",
  LIVE
)
const allTop = queries.pihole<Clients>("stats/top_clients?count=200", LIVE)
const tally = (c?: Clients) => new Map(c?.clients.map((x) => [x.ip, x.count]))

const SHOWN: Record<Show, (d: Device) => boolean> = {
  all: () => true,
  online: isOnline,
  held: (d) => heldBy(d).length > 0,
}

/** Devices that may only get online once someone said so. */
function Waiting({
  devices,
  onName,
}: {
  devices: Device[]
  onName: (d: Device) => void
}) {
  const { unblock } = useDevice()
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {devices.map((d) => (
        <li
          key={d.ip}
          className="flex flex-wrap items-center gap-4 rounded-[1.75rem] bg-lime-soft p-4 pr-5 text-lime-text"
        >
          <Art
            name={pictureOf(d)}
            width={64}
            className="size-16 object-contain"
          />
          <span className="grid min-w-40 flex-1">
            <span className="font-medium">{nameOf(d)} wants to get online</span>
            <span className="text-[13px] opacity-80">{d.ip}</span>
          </span>
          <Button variant="secondary" onClick={() => onName(d)}>
            Name it
          </Button>
          <Button variant="lime" onClick={() => unblock(d)}>
            Allow
          </Button>
        </li>
      ))}
    </ul>
  )
}

/** Every device, with the ways it can be held back. */
function Devices() {
  const query = useQuery(queries.devices)
  const usage = useQuery(queries.usage(1)).data
  const all = useQuery(allTop).data
  const blocked = useQuery(blockedTop).data
  const groupsOf = useGroupsOf()
  const [search, setSearch] = useState("")
  const [show, setShow] = useState<Show>("all")
  const [wall, setWall] = useState(false)
  const [renaming, setRenaming] = useState<Device | null>(null)
  const { block, unblock } = useDevice()
  const today = useMemo(
    () => new Map(usage?.devices.map((d) => [d.ip, d.down + d.up])),
    [usage]
  )
  const total = [...today.values()].reduce((n, v) => n + v, 0)
  const [asked, stopped] = useMemo(
    () => [tally(all), tally(blocked)],
    [all, blocked]
  )
  const devices = query.data?.devices ?? []
  const waiting = query.data?.ask_first
    ? devices.filter((d) => d.target === "REJECT" && !d.named)
    : []
  const lookups = (d: Device) => {
    const n = asked.get(d.ip) ?? 0
    return n
      ? `${count(n)} lookups, ${(((stopped.get(d.ip) ?? 0) / n) * 100).toFixed(0)}% blocked`
      : undefined
  }
  const card = (d: Device) => (
    <DeviceCard
      device={d}
      share={total ? (today.get(d.ip) ?? 0) / total : 0}
      doing={lookups(d)}
      figure={bytes(today.get(d.ip))}
    >
      <RouteSelect device={d} className="min-w-0 flex-1" />
      <PauseMenu device={d} by="clash" round />
      <RowMenu
        label={nameOf(d)}
        items={[
          { label: "Rename", run: () => setRenaming(d) },
          d.target === "REJECT"
            ? { label: "Unblock internet", run: () => unblock(d) }
            : {
                label: "Block internet",
                danger: true,
                run: () => void block(d),
              },
        ]}
      />
    </DeviceCard>
  )
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return (
    <Page
      title="Devices"
      actions={
        <>
          <Segments
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              ["all", "All"],
              ["online", "Online"],
              ["held", "Held back"],
            ]}
          />
          <Button
            variant={wall ? "lime" : "secondary"}
            size="icon"
            aria-pressed={wall}
            aria-label="Wall"
            title="Wall"
            onClick={() => setWall(!wall)}
          >
            <ExpandIcon />
          </Button>
          <Input
            type="search"
            className="w-56"
            placeholder="Name or address"
            aria-label="Find a device"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </>
      }
    >
      {waiting.length > 0 && <Waiting devices={waiting} onName={setRenaming} />}
      <Load query={query}>
        {(data) => {
          const rows = data.devices
            .filter(SHOWN[show])
            .filter((d) => {
              const text =
                `${nameOf(d)} ${d.about?.what ?? ""} ${d.vendor ?? ""} ${d.ip} ${d.mac ?? ""} ${groupsOf(d.ip) ?? ""}`.toLowerCase()
              return words.every((w) => text.includes(w))
            })
            .sort(
              (a, b) =>
                Number(isOnline(b)) - Number(isOnline(a)) ||
                (today.get(b.ip) ?? 0) - (today.get(a.ip) ?? 0)
            )
          return rows.length ? (
            wall ? (
              <Wall
                label="Devices"
                className="h-[max(28rem,calc(100dvh-13rem))]"
                items={rows.map((d) => ({ key: d.ip, content: card(d) }))}
              />
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
                {rows.map((d) => (
                  <li key={d.ip} className="reveal">
                    {card(d)}
                  </li>
                ))}
              </ul>
            )
          ) : (
            <Blank picture>
              {search || show !== "all"
                ? "No matches"
                : (data.error ?? "No devices seen yet")}
            </Blank>
          )
        }}
      </Load>
      <Button
        variant="link"
        className="mx-auto text-muted-foreground"
        nativeButton={false}
        render={<Link to="/clash/protection" />}
      >
        Ask before new devices get online
      </Button>
      <RenameDevice device={renaming} onClose={() => setRenaming(null)} />
    </Page>
  )
}

export const Route = createFileRoute("/common/devices")({
  loader: load([
    queries.devices,
    queries.usage(1),
    queries.deviceGroups,
    blockedTop,
    allTop,
  ]),
  component: Devices,
})

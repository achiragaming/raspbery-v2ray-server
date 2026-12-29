import { Link } from "@tanstack/react-router"
import { useMemo, useState } from "react"
import { useConfirm } from "@/components/confirm"
import { DataTable, type Column } from "@/components/data-table"
import {
  heldBy,
  isNew,
  isOnline,
  KINDS,
  listed,
  nameOf,
  RenameDevice,
  useDevice,
} from "@/components/device-about"
import { Badge } from "@/components/ui/badge"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Dot, Load, Panel } from "@/components/panel"
import { PauseMenu } from "@/components/pause-menu"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { queries, useAction, type Device } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { ago, bytes, targetName } from "@/lib/format"

const id = (d: Device) => d.ip
const WIDTHS = [0, 120, 148, 88, 92, 168, 112]
const DROP = ["seen", "today", "ip", "target", "status"]
const statusOf = (d: Device) =>
  d.target === "REJECT"
    ? "Blocked"
    : d.access === "waiting"
      ? "Waiting"
      : d.access === "undecided"
        ? "Not approved"
        : "Approved"
const LOOKS = {
  Blocked: "destructive",
  Waiting: "default",
  "Not approved": "outline",
  Approved: "secondary",
} as const
const body = (d: Device, change: Partial<Device>) => ({
  name: d.name ?? "",
  mac: d.mac ?? "",
  target: d.target ?? "DEFAULT",
  ...change,
})
const order = (ip: string) =>
  ip.split(".").reduce((n, part) => n * 256 + Number(part), 0)
/** Every device with its route, and what can be done about it. */
export function Devices() {
  const query = useQuery(queries.devices)
  const usage = useQuery(queries.usage(1)).data
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<Device | null>(null)
  const { mutate } = useAction()
  const confirm = useConfirm()
  const { isPending, approve, disapprove, block, unblock } = useDevice()
  const only = query.data?.protect.approved_only ?? false
  const devices = query.data?.devices ?? []
  const waiting = devices.filter((d) => statusOf(d) === "Waiting")
  const undecided = devices.filter(
    (d) => statusOf(d) === "Not approved" && isOnline(d)
  )
  const approveOnline = async () => {
    if (
      await confirm({
        title: `Approve ${undecided.length === 1 ? "this device" : `these ${undecided.length} devices`}?`,
        body: `${listed(undecided.map(nameOf))}. Leave out what you don't know by approving the others one by one.`,
        action: "Approve",
      })
    )
      approve(...undecided)
  }
  const targets = query.data?.targets
  const columns = useMemo<Column<Device>[]>(() => {
    const today = new Map(usage?.devices.map((d) => [d.ip, d.down + d.up]))
    return [
      {
        id: "name",
        header: "Device",
        accessorFn: (d) =>
          `${nameOf(d)} ${statusOf(d)} ${d.about?.what ?? ""} ${d.vendor ?? ""} ${d.mac ?? ""}`,
        cell: ({ row: { original: d } }) => {
          const Icon = KINDS[d.about?.kind ?? "unknown"]
          return (
            <Link
              to="/clash/devices/$ip"
              params={{ ip: d.ip }}
              className="flex items-center gap-3 py-1.5 outline-none hover:underline focus-visible:underline"
            >
              <span className="relative grid size-9 shrink-0 place-items-center rounded-lg border bg-background">
                <Icon className="size-4.5" />
                {isOnline(d) && (
                  <span className="absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-card leading-none">
                    <Dot ok />
                  </span>
                )}
              </span>
              <span className="grid min-w-0 grid-cols-1">
                <span className="truncate" title={nameOf(d)}>
                  {nameOf(d)}
                </span>
                <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                  <span className="truncate">
                    {(statusOf(d) !== "Waiting" && heldBy(d)[0]) ||
                      (d.about?.what ?? d.vendor)}
                  </span>
                  {isNew(d) && (
                    <Badge
                      variant="secondary"
                      className="h-4 px-1.5 text-[11px]"
                    >
                      New
                    </Badge>
                  )}
                </span>
              </span>
            </Link>
          )
        },
      },
      {
        id: "status",
        header: "Status",
        accessorFn: statusOf,
        cell: ({ row: { original: d } }) => (
          <Badge variant={LOOKS[statusOf(d)]}>{statusOf(d)}</Badge>
        ),
      },
      {
        accessorKey: "ip",
        header: "Address",
        sortFn: (a, b) => order(a.original.ip) - order(b.original.ip),
        cell: ({ row: { original: d } }) => (
          <div className="grid tabular-nums">
            <span>{d.ip}</span>
            <span className="text-[13px] text-muted-foreground">{d.mac}</span>
          </div>
        ),
      },
      {
        id: "today",
        header: "Today",
        accessorFn: (d) => today.get(d.ip) ?? 0,
        cell: ({ row }) => (
          <span className="tabular-nums">
            {bytes(today.get(row.original.ip))}
          </span>
        ),
      },
      {
        id: "seen",
        header: "Last seen",
        accessorFn: (d) => d.seen ?? 0,
        cell: ({ row: { original: d } }) => (
          <span className="text-muted-foreground">
            {d.seen ? ago(d.seen) : "–"}
          </span>
        ),
      },
      {
        id: "target",
        header: "Route",
        accessorFn: (d) => targetName(d.target ?? "DEFAULT"),
        cell: ({ row: { original: d } }) => (
          <div className="grid gap-1 py-2">
            <OptionSelect
              label={`Route for ${nameOf(d)}`}
              className="w-36"
              value={d.target ?? "DEFAULT"}
              options={targetOptions(["DEFAULT", ...(targets ?? [])])}
              onChange={(target) =>
                mutate({
                  path: `/devices/${d.ip}`,
                  method: "PUT",
                  body: body(d, { target }),
                  done: "Route changed",
                })
              }
            />
            {d.schedule && (
              <span className="max-w-36 truncate text-[13px] text-muted-foreground">
                {d.schedule.name}: {targetName(d.schedule.target)}
              </span>
            )}
          </div>
        ),
      },
      {
        id: "menu",
        header: "",
        enableSorting: false,
        cell: ({ row: { original: d } }) => (
          <div className="flex justify-end gap-1">
            <PauseMenu device={d} by="clash" small />
            <RowMenu
              label={nameOf(d)}
              items={[
                (d.access === "waiting" || d.access === "undecided") && {
                  label: "Approve",
                  run: () => approve(d),
                },
                d.access === "approved" && {
                  label: "Remove approval",
                  run: () => void disapprove(d, only),
                },
                { label: "Rename", run: () => setEditing(d) },
                d.target === "REJECT"
                  ? { label: "Unblock internet", run: () => unblock(d) }
                  : { label: "Block internet", run: () => void block(d) },
              ]}
            />
          </div>
        ),
      },
    ]
    // oxlint-disable-next-line react/exhaustive-deps -- the actions only wrap `mutate`
  }, [targets, mutate, usage, only])
  return (
    <>
      {waiting.length > 0 && (
        <Panel
          title="Waiting for you"
          flush
          actions={
            waiting.length > 1 && (
              <Button
                variant="outline"
                disabled={isPending}
                onClick={() => approve(...waiting)}
              >
                Approve all
              </Button>
            )
          }
        >
          <ul className="divide-y border-t">
            {waiting.map((d) => {
              const Icon = KINDS[d.about?.kind ?? "unknown"]
              return (
                <li
                  key={d.ip}
                  className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm"
                >
                  <Icon className="size-5" />
                  <span className="min-w-40 flex-1">
                    {nameOf(d)} wants to get online
                    <span className="ml-2 text-muted-foreground">{d.ip}</span>
                  </span>
                  <Button disabled={isPending} onClick={() => approve(d)}>
                    Approve
                  </Button>
                  <Button variant="outline" onClick={() => setEditing(d)}>
                    Name it
                  </Button>
                </li>
              )
            })}
          </ul>
        </Panel>
      )}
      <Panel
        title="Devices"
        flush
        actions={
          <>
            {undecided.length > 0 && (
              <Button
                variant="outline"
                disabled={isPending}
                onClick={() => void approveOnline()}
              >
                Approve {undecided.length} online
              </Button>
            )}
            <Input
              className="w-48"
              placeholder="Filter"
              aria-label="Filter devices"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </>
        }
      >
        <Load query={query}>
          {(d) => (
            <DataTable
              data={d.devices}
              columns={columns}
              search={search}
              rowId={id}
              widths={WIDTHS}
              drop={DROP}
              empty={d.error ?? "No devices seen yet"}
            />
          )}
        </Load>
      </Panel>
      <RenameDevice device={editing} onClose={() => setEditing(null)} />
    </>
  )
}

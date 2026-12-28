import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { DataTable, type Column } from "@/components/data-table"
import { FormDialog, text, TextField } from "@/components/form"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { queries, useAction, type Device } from "@/lib/api"
import { ago, bytes, targetName } from "@/lib/format"

const id = (d: Device) => d.ip
const WIDTHS = [0, 152, 92, 104, 184, 124]
const nameOf = (d: Device) => d.name || d.ip
const body = (d: Device, change: Partial<Device>) => ({
  name: d.name ?? "",
  mac: d.mac ?? "",
  target: d.target ?? "DEFAULT",
  ...change,
})
const order = (ip: string) =>
  ip.split(".").reduce((n, part) => n * 256 + Number(part), 0)
const time = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString([], {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
const untilMorning = () => {
  const t = new Date()
  if (t.getHours() >= 7) t.setDate(t.getDate() + 1)
  t.setHours(7, 0, 0, 0)
  return Math.ceil((t.getTime() - Date.now()) / 60000)
}
function Devices() {
  const query = useQuery(queries.devices)
  const usage = useQuery(queries.usage(1)).data
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<Device | null>(null)
  const { mutate } = useAction()
  const targets = query.data?.targets
  const columns = useMemo<Column<Device>[]>(() => {
    const today = new Map(usage?.devices.map((d) => [d.ip, d.down + d.up]))
    const pause = (d: Device, minutes: number) =>
      mutate({
        path: `/devices/${d.ip}/pause`,
        body: { minutes },
        done: `${nameOf(d)} ${minutes ? "paused" : "resumed"}`,
      })
    return [
      {
        id: "name",
        header: "Device",
        accessorFn: (d) => `${d.name ?? ""} ${d.vendor ?? ""} ${d.mac ?? ""}`,
        cell: ({ row: { original: d } }) => (
          <div className="grid grid-cols-1">
            <span className="truncate">{d.name || "Unnamed"}</span>
            {d.vendor && (
              <span className="truncate text-[13px] text-muted-foreground">
                {d.vendor}
              </span>
            )}
          </div>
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
        cell: ({ row: { original: d } }) =>
          d.paused_until ? (
            <Button
              variant="outline"
              className="w-40 justify-between"
              onClick={() => pause(d, 0)}
            >
              Resume
              <span className="font-normal text-muted-foreground">
                {time(d.paused_until)}
              </span>
            </Button>
          ) : (
            <div className="grid gap-1 py-2">
              <OptionSelect
                label={`Route for ${nameOf(d)}`}
                className="w-40"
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
                <span className="max-w-40 truncate text-[13px] text-muted-foreground">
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
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link to="/pihole/devices/$ip" params={{ ip: d.ip }} />}
            >
              DNS
            </Button>
            <RowMenu
              label={nameOf(d)}
              items={[
                { label: "Rename", run: () => setEditing(d) },
                { label: "Pause for 30 minutes", run: () => pause(d, 30) },
                { label: "Pause for 1 hour", run: () => pause(d, 60) },
                {
                  label: "Pause until 7:00",
                  run: () => pause(d, untilMorning()),
                },
              ]}
            />
          </div>
        ),
      },
    ]
  }, [targets, mutate, usage])
  return (
    <>
      <Panel
        title="Devices"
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
        <Load query={query}>
          {(d) => (
            <DataTable
              data={d.devices}
              columns={columns}
              search={search}
              rowId={id}
              widths={WIDTHS}
              empty={d.error ?? "No devices seen yet"}
            />
          )}
        </Load>
      </Panel>
      <FormDialog
        title="Rename device"
        action="Save"
        open={!!editing}
        onOpenChange={(open) => !open && setEditing(null)}
        submit={(data) => ({
          path: `/devices/${editing!.ip}`,
          method: "PUT",
          body: body(editing!, { name: text(data, "name") }),
          done: "Device saved",
        })}
      >
        <TextField
          label="Name"
          name="name"
          maxLength={60}
          defaultValue={editing?.name ?? ""}
        />
      </FormDialog>
    </>
  )
}

export const Route = createFileRoute("/common/")({
  loader: load([queries.devices, queries.usage(1)]),
  component: Devices,
})

import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Blank, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type Device, type Schedule } from "@/lib/api"
import { targetName } from "@/lib/format"

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const NEW: Schedule = {
  name: "",
  devices: [],
  target: "REJECT",
  days: [0, 1, 2, 3, 4, 5, 6],
  start: "22:00",
  end: "07:00",
  enabled: true,
}

const dayNames = (days: number[]) => {
  const key = [...days].sort().join("")
  return (
    { "0123456": "Every day", "01234": "Weekdays", "56": "Weekends" }[key] ??
    [...days]
      .sort()
      .map((d) => DAYS[d])
      .join(", ")
  )
}

function Editor({
  all,
  index,
  devices,
  targets,
  onClose,
}: {
  all: Schedule[]
  index: number
  devices: Device[]
  targets: string[]
  onClose: () => void
}) {
  const old = all[index] ?? NEW
  const isNew = index >= all.length
  const [target, setTarget] = useState(old.target)
  const known = [
    ...devices,
    ...old.devices
      .filter((ip) => !devices.some((d) => d.ip === ip))
      .map((ip): Device => ({ ip })),
  ]
  return (
    <FormDialog
      title={isNew ? "Add schedule" : `Edit ${old.name}`}
      action={isNew ? "Add" : "Save"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const next = {
          ...old,
          target,
          name: text(data, "name"),
          start: text(data, "start"),
          end: text(data, "end"),
          days: data.getAll("days").map(Number),
          devices: data.getAll("devices").map(String),
        }
        return {
          path: "/schedules",
          method: "PUT",
          body: isNew ? [...all, next] : all.with(index, next),
          done: "Schedule saved",
        }
      }}
    >
      <TextField
        label="Name"
        name="name"
        required
        maxLength={60}
        defaultValue={old.name}
        placeholder="Bedtime"
      />
      <div className="grid grid-cols-2 gap-4">
        <TextField
          label="From"
          name="start"
          type="time"
          required
          defaultValue={old.start}
        />
        <TextField
          label="To"
          name="end"
          type="time"
          required
          defaultValue={old.end}
        />
      </div>
      <Labelled label="Days">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {DAYS.map((name, day) => (
            <label key={name} className="flex items-center gap-2 text-sm">
              <Checkbox
                name="days"
                value={String(day)}
                defaultChecked={old.days.includes(day)}
              />
              {name}
            </label>
          ))}
        </div>
      </Labelled>
      <Labelled label="Devices">
        <div className="grid max-h-48 gap-2 overflow-y-auto">
          {known.map((d) => (
            <label key={d.ip} className="flex items-center gap-2 text-sm">
              <Checkbox
                name="devices"
                value={d.ip}
                defaultChecked={old.devices.includes(d.ip)}
              />
              <span className="truncate">
                {d.name || d.vendor || "Unnamed"}
              </span>
              <span className="ml-auto text-muted-foreground tabular-nums">
                {d.ip}
              </span>
            </label>
          ))}
        </div>
      </Labelled>
      <Labelled label="Route">
        <OptionSelect
          label="Route"
          className="w-full"
          value={target}
          onChange={setTarget}
          options={targetOptions(targets)}
        />
      </Labelled>
    </FormDialog>
  )
}

function Schedules() {
  const query = useQuery(queries.devices)
  const [editing, setEditing] = useState<number | null>(null)
  const { mutate } = useAction()
  const confirm = useConfirm()
  const save = (body: Schedule[]) =>
    mutate({ path: "/schedules", method: "PUT", body })
  return (
    <>
      <Panel
        title="Schedules"
        flush
        actions={
          <Button
            disabled={!query.data}
            onClick={() => setEditing(query.data!.schedules.length)}
          >
            Add schedule
          </Button>
        }
      >
        <Load query={query}>
          {({ schedules: all, devices }) => {
            const name = (ip: string) =>
              devices.find((d) => d.ip === ip)?.name || ip
            if (!all.length) return <Blank>No schedules yet</Blank>
            return (
              <ul className="divide-y">
                {all.map((s, i) => (
                  <li
                    key={s.name}
                    className="flex min-h-16 items-center gap-4 py-3 pr-4 pl-6 text-sm"
                  >
                    <div className="grid min-w-0 flex-1">
                      <span className="truncate">{s.name}</span>
                      <span className="truncate text-[13px] text-muted-foreground">
                        {dayNames(s.days)}, {s.start}–{s.end} ·{" "}
                        {s.devices.map(name).join(", ")}
                      </span>
                    </div>
                    <span>{targetName(s.target)}</span>
                    <Switch
                      aria-label={`Use ${s.name}`}
                      checked={s.enabled}
                      onCheckedChange={(enabled) =>
                        save(all.with(i, { ...s, enabled }))
                      }
                    />
                    <RowMenu
                      label={s.name}
                      items={[
                        { label: "Edit", run: () => setEditing(i) },
                        {
                          label: "Delete",
                          danger: true,
                          run: async () => {
                            if (
                              await confirm({
                                title: `Delete ${s.name}?`,
                                action: "Delete",
                              })
                            )
                              save(all.toSpliced(i, 1))
                          },
                        },
                      ]}
                    />
                  </li>
                ))}
              </ul>
            )
          }}
        </Load>
      </Panel>
      {editing !== null && query.data && (
        <Editor
          all={query.data.schedules}
          index={editing}
          devices={query.data.devices}
          targets={query.data.targets}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/common/schedules")({
  loader: load([queries.devices]),
  component: Schedules,
})

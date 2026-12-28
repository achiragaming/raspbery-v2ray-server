import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { cn } from "@/lib/utils"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { nameOf } from "@/components/device-about"
import { PlusIcon } from "@/components/icons"
import { Badge } from "@/components/ui/badge"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Blank, Load, Page } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { CheckChip } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type Device, type Schedule } from "@/lib/api"
import { useQuery } from "@/lib/query"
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
        <div className="flex flex-wrap gap-2">
          {DAYS.map((name, day) => (
            <CheckChip
              key={name}
              name="days"
              value={String(day)}
              defaultChecked={old.days.includes(day)}
            >
              {name}
            </CheckChip>
          ))}
        </div>
      </Labelled>
      <Labelled label="Devices">
        <div className="flex max-h-52 flex-wrap gap-2 overflow-y-auto">
          {known.map((d) => (
            <CheckChip
              key={d.ip}
              name="devices"
              value={d.ip}
              defaultChecked={old.devices.includes(d.ip)}
            >
              <span className="truncate" title={d.ip}>
                {d.name || d.vendor || d.ip}
              </span>
            </CheckChip>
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

const HOURS = Array.from({ length: 24 }, (_, i) => i)

/** The day by the hour, with the ones it is about lit. */
function Hours({
  start,
  end,
  on,
}: {
  start: string
  end: string
  on: boolean
}) {
  const [from, to] = [start, end].map((t) => {
    const [h, m] = t.split(":").map(Number)
    return h + m / 60
  })
  const inside = (h: number) =>
    from <= to ? h >= from && h < to : h >= from || h < to
  return (
    <span className="flex h-7 gap-1" aria-hidden>
      {HOURS.map((h) => (
        <span
          key={h}
          className={cn(
            "flex-1 rounded-full transition-colors duration-500",
            inside(h + 0.5)
              ? on
                ? "bg-lime"
                : "bg-foreground/30"
              : "bg-foreground/[0.08]"
          )}
        />
      ))}
    </span>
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
    <Page
      title="Schedules"
      actions={
        <Button
          disabled={!query.data}
          onClick={() => setEditing(query.data!.schedules.length)}
        >
          <PlusIcon />
          Add schedule
        </Button>
      }
    >
      <Load query={query}>
        {({ schedules: all, devices }) => {
          const name = (ip: string) => {
            const device = devices.find((d) => d.ip === ip)
            return device ? nameOf(device) : ip
          }
          if (!all.length)
            return (
              <Blank picture>
                A schedule changes the route of devices at certain hours, such
                as no internet at bedtime.
              </Blank>
            )
          return (
            <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {all.map((s, i) => (
                <li
                  key={s.name}
                  className={cn(
                    "group/tile relative grid gap-5 rounded-[1.75rem] border bg-card p-6 transition-colors duration-300 hover:border-foreground/20",
                    !s.enabled && "text-muted-foreground"
                  )}
                >
                  <button
                    type="button"
                    aria-label={`Edit ${s.name}`}
                    className="absolute inset-0 rounded-[inherit] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]"
                    onClick={() => setEditing(i)}
                  />
                  <div className="flex items-start justify-between gap-3">
                    <div className="grid min-w-0 gap-0.5">
                      <h2 className="truncate text-sm font-medium">{s.name}</h2>
                      <span className="text-[13px] text-muted-foreground">
                        {dayNames(s.days)}
                      </span>
                    </div>
                    <span className="relative flex items-center gap-2">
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
                    </span>
                  </div>
                  <span className="font-display text-4xl font-semibold tracking-tight">
                    {s.start}–{s.end}
                  </span>
                  <Hours start={s.start} end={s.end} on={s.enabled} />
                  <div className="flex min-w-0 items-center gap-2">
                    <Badge
                      variant={
                        s.target === "REJECT" ? "destructive" : "secondary"
                      }
                    >
                      {targetName(s.target)}
                    </Badge>
                    <span className="truncate text-[13px] text-muted-foreground">
                      {s.devices.map(name).join(", ")}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )
        }}
      </Load>
      {editing !== null && query.data && (
        <Editor
          all={query.data.schedules}
          index={editing}
          devices={query.data.devices}
          targets={query.data.targets}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  )
}

export const Route = createFileRoute("/common/schedules")({
  loader: load([queries.devices]),
  component: Schedules,
})

import { useState } from "react"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { PauseIcon, PlayIcon } from "@/components/icons"
import { OptionSelect } from "@/components/option-select"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { nameOf, useDevice } from "@/components/device-about"
import type { Device } from "@/lib/api"

const UNITS = [
  { value: "1", label: "minutes" },
  { value: "60", label: "hours" },
  { value: "1440", label: "days" },
]
const WEEK = 7 * 24 * 60

const untilMorning = () => {
  const t = new Date()
  if (t.getHours() >= 7) t.setDate(t.getDate() + 1)
  t.setHours(7, 0, 0, 0)
  return Math.ceil((t.getTime() - Date.now()) / 60000)
}

/** Holds a device back for a while. Clash stops its internet, Pi-hole only its DNS. */
export function PauseMenu({
  device: d,
  by,
  round,
}: {
  device: Device
  by: "clash" | "pihole"
  /** Only the icon, for where there is little room. */
  round?: boolean
}) {
  const [custom, setCustom] = useState(false)
  const [unit, setUnit] = useState("60")
  const { isPending, pause, pauseDns } = useDevice()
  const hold = by === "clash" ? pause : pauseDns
  const what = by === "clash" ? "internet" : "DNS"
  if (by === "clash" ? d.paused_until : d.dns_paused_until)
    return (
      <Button
        variant="lime"
        size={round ? "icon" : "default"}
        disabled={isPending}
        aria-label={`Resume ${what} on ${nameOf(d)}`}
        title={round ? `Resume ${what}` : undefined}
        onClick={() => hold(d, 0)}
      >
        <PlayIcon />
        {!round && `Resume ${what}`}
      </Button>
    )
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              size={round ? "icon" : "default"}
              variant="secondary"
              disabled={isPending}
              aria-label={`Pause ${what} on ${nameOf(d)}`}
              title={round ? `Pause ${what}` : undefined}
            />
          }
        >
          <PauseIcon />
          {!round && `Pause ${what}`}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuItem onClick={() => hold(d, 15)}>
            15 minutes
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => hold(d, 60)}>
            1 hour
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => hold(d, 180)}>
            3 hours
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => hold(d, untilMorning())}>
            Until 7:00
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setCustom(true)}>
            Custom
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FormDialog
        title={`Pause ${what} of ${nameOf(d)}`}
        action="Pause"
        open={custom}
        onOpenChange={setCustom}
        submit={(data) => ({
          path: `/devices/${d.ip}/${by === "clash" ? "pause" : "dns-pause"}`,
          body: { minutes: Number(text(data, "amount")) * Number(unit) },
          done: `${nameOf(d)} is paused`,
        })}
      >
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label="For"
            name="amount"
            type="number"
            min={1}
            max={Math.floor(WEEK / Number(unit))}
            required
            autoFocus
            defaultValue={2}
          />
          <Labelled label="Unit">
            <OptionSelect
              label="Unit"
              className="w-full"
              value={unit}
              onChange={setUnit}
              options={UNITS}
            />
          </Labelled>
        </div>
      </FormDialog>
    </>
  )
}

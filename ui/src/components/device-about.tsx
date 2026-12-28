import { useState, type ReactNode } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, text, TextField } from "@/components/form"
import {
  BlockIcon,
  ComputerIcon,
  ConsoleIcon,
  HomeDeviceIcon,
  PhoneIcon,
  RenameIcon,
  ServerIcon,
  TvIcon,
  UnknownIcon,
  type Icon,
} from "@/components/icons"
import { PauseMenu } from "@/components/pause-menu"
import { Dot, Load, Panel, surface } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Device, type DeviceKind } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { ago, bytes, day, hour, isPast } from "@/lib/format"
import { cn } from "@/lib/utils"

export const KINDS: Record<DeviceKind, Icon> = {
  phone: PhoneIcon,
  computer: ComputerIcon,
  tv: TvIcon,
  console: ConsoleIcon,
  home: HomeDeviceIcon,
  server: ServerIcon,
  unknown: UnknownIcon,
}

const MINUTE = 60
const DAY = 86400

export const nameOf = (d: Device) =>
  d.name?.replace(/\.lan$/, "") || d.about?.what || d.ip

export const isOnline = (d: Device) =>
  !!d.connections || !isPast((d.about?.last ?? d.seen ?? 0) + 10 * MINUTE)

export const isNew = (d: Device) =>
  !!d.about?.first && !isPast(d.about.first + 3 * DAY)

/** What holds this device back right now, and who does it. */
export function heldBy(d: Device) {
  const by: string[] = []
  if (d.target === "REJECT") by.push("Blocked by Clash")
  if (d.paused_until) by.push(`Paused by Clash until ${hour(d.paused_until)}`)
  if (d.dns_paused_until)
    by.push(`DNS paused by Pi-hole until ${hour(d.dns_paused_until)}`)
  return by
}

const listed = (names: string[]) =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(names)

/** Everything a device can be asked to do, wherever it is shown. */
export function useDevice() {
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const change = (d: Device, to: Partial<Device>, done: string) =>
    mutate({
      path: `/devices/${d.ip}`,
      method: "PUT",
      body: {
        name: d.name ?? "",
        mac: d.mac ?? "",
        target: d.target ?? "DEFAULT",
        ...to,
      },
      done,
    })
  return {
    isPending,
    pause: (d: Device, minutes: number) =>
      mutate({
        path: `/devices/${d.ip}/pause`,
        body: { minutes },
        done: minutes ? `${nameOf(d)} is paused` : `${nameOf(d)} is back`,
      }),
    pauseDns: (d: Device, minutes: number) =>
      mutate({
        path: `/devices/${d.ip}/dns-pause`,
        body: { minutes },
        done: minutes
          ? `DNS of ${nameOf(d)} is paused`
          : `DNS of ${nameOf(d)} is back`,
      }),
    block: async (d: Device) => {
      if (
        await confirm({
          title: `Block ${nameOf(d)}?`,
          body: "It gets no internet until you unblock it. To keep someone out for good, change your Wi-Fi password.",
          action: "Block",
        })
      )
        change(d, { target: "REJECT" }, `${nameOf(d)} is blocked`)
    },
    unblock: (d: Device) =>
      change(d, { target: "DEFAULT" }, `${nameOf(d)} is unblocked`),
  }
}

export function RenameDevice({
  device: d,
  onClose,
}: {
  device: Device | null
  onClose: () => void
}) {
  return (
    <FormDialog
      title="Rename device"
      action="Save"
      open={!!d}
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => ({
        path: `/devices/${d!.ip}`,
        method: "PUT",
        body: {
          name: text(data, "name"),
          mac: d!.mac ?? "",
          target: d!.target ?? "DEFAULT",
        },
        done: "Name saved",
      })}
    >
      <TextField
        label="Name"
        name="name"
        maxLength={60}
        autoFocus
        defaultValue={d?.name?.replace(/\.lan$/, "") ?? ""}
        placeholder="Mum's phone"
      />
    </FormDialog>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 px-6 py-4">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd className="truncate text-sm font-medium tabular-nums">{children}</dd>
    </div>
  )
}

/** Who or what this is, for someone who sees an unfamiliar name. */
export function DeviceAbout({
  device: d,
  by,
  today,
  others,
}: {
  device: Device
  /** Whose page this is, and so who acts. */
  by: "clash" | "pihole"
  today?: number
  /** The same device under another address. */
  others: Device[]
}) {
  const [renaming, setRenaming] = useState(false)
  const { isPending, block, unblock } = useDevice()
  const held = heldBy(d)
  const a = d.about
  const Icon = KINDS[a?.kind ?? "unknown"]
  const online = isOnline(d)
  const blocked = d.target === "REJECT"
  const used = a?.apps.length ? `Mostly used for ${listed(a.apps)}.` : ""
  return (
    <section className={surface}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-6">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl border bg-background">
          <Icon className="size-7" />
        </span>
        <div className="grid min-w-0 flex-1 basis-60 gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-xl leading-7 font-semibold tracking-tight">
              {nameOf(d)}
            </h2>
            <button
              type="button"
              aria-label="Rename"
              title="Rename"
              className="shrink-0 rounded-md p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              onClick={() => setRenaming(true)}
            >
              <RenameIcon className="size-4" />
            </button>
            {isNew(d) && <Badge>New</Badge>}
          </div>
          <p className="text-sm text-pretty text-muted-foreground">
            {[a?.what ?? d.vendor, used].filter(Boolean).join(". ")}
          </p>
          {held.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-2">
              {held.map((text) => (
                <Badge key={text} variant="destructive">
                  {text}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {(by === "pihole" || !blocked) && <PauseMenu device={d} by={by} />}
          {by === "clash" && (
            <Button
              variant={blocked ? "default" : "outline"}
              disabled={isPending}
              onClick={() => (blocked ? unblock(d) : void block(d))}
            >
              {!blocked && <BlockIcon />}
              {blocked ? "Unblock" : "Block"}
            </Button>
          )}
        </div>
      </div>
      <dl
        className={cn(
          "grid grid-cols-2 border-t sm:grid-cols-3 lg:grid-cols-5",
          "[&>*]:border-border sm:[&>*+*]:border-l max-sm:[&>*:nth-child(even)]:border-l"
        )}
      >
        <Fact label="Status">
          <span className="flex items-center gap-2">
            <Dot ok={online ? true : null} />
            {online ? "Online" : `Last here ${ago(a?.last ?? d.seen ?? 0)}`}
          </span>
        </Fact>
        <Fact label="First seen">{a?.first ? day(a.first) : "–"}</Fact>
        <Fact label="Used today">{bytes(today)}</Fact>
        <Fact label="Address">{d.ip}</Fact>
        <Fact label="Maker">
          {d.vendor || (a?.private ? "Hidden by the device" : "Unknown")}
        </Fact>
      </dl>
      {others.length > 0 && (
        <p className="border-t px-6 py-3 text-[13px] text-muted-foreground">
          Also here as {listed(others.map((o) => o.ip))}, for example over Wi-Fi
          and cable.
        </p>
      )}
      <RenameDevice
        device={renaming ? d : null}
        onClose={() => setRenaming(false)}
      />
    </section>
  )
}

/** What people most often want to keep off a device, with the list that knows its addresses. */
const APPS: [name: string, list: string][] = [
  ["YouTube", "youtube"],
  ["TikTok", "tiktok"],
  ["Facebook", "facebook"],
  ["Instagram", "instagram"],
  ["WhatsApp", "whatsapp"],
  ["Snapchat", "snap"],
  ["Telegram", "telegram"],
  ["Discord", "discord"],
  ["Netflix", "netflix"],
  ["Spotify", "spotify"],
  ["Steam", "steam"],
  ["Roblox", "roblox"],
  ["X", "twitter"],
  ["Reddit", "reddit"],
  ["Adult sites", "category-porn"],
]

/** One tap keeps an app off this device only. */
export function BlockApps({ device: d }: { device: Device }) {
  const query = useQuery(queries.routing)
  const { mutate, isPending } = useAction()
  return (
    <Panel title="Block on this device">
      <Load query={query}>
        {({ rules }) => (
          <div className="flex flex-wrap gap-2">
            {APPS.map(([name, list]) => {
              const same = (r: (typeof rules)[number]) =>
                r.kind === "GEOSITE" && r.value === list && r.from === d.ip
              const on = rules.some((r) => same(r) && r.target === "REJECT")
              const others = rules.filter((r) => !same(r))
              const rule = {
                kind: "GEOSITE",
                value: list,
                from: d.ip,
                target: "REJECT",
                enabled: true,
                note: "",
              }
              return (
                <Button
                  key={list}
                  size="sm"
                  variant={on ? "destructive" : "outline"}
                  aria-pressed={on}
                  disabled={isPending}
                  onClick={() =>
                    mutate({
                      path: "/rules",
                      method: "PUT",
                      body: on ? others : [rule, ...others],
                      done: `${name} is ${on ? "allowed" : "blocked"} on ${nameOf(d)}`,
                    })
                  }
                >
                  {on && <BlockIcon />}
                  {name}
                </Button>
              )
            })}
          </div>
        )}
      </Load>
    </Panel>
  )
}

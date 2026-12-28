import { Art } from "@/components/art"
import { useConfirm } from "@/components/confirm"
import { FormDialog, text, TextField } from "@/components/form"
import {
  BlockIcon,
  ComputerIcon,
  ConsoleIcon,
  HomeDeviceIcon,
  PhoneIcon,
  ServerIcon,
  TvIcon,
  UnknownIcon,
  type Icon,
} from "@/components/icons"
import { PauseMenu } from "@/components/pause-menu"
import { Dot } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Facts } from "@/components/ui/sheet"
import { useAction, type Device, type DeviceKind } from "@/lib/api"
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
  if (d.sites_only) by.push("Only its own websites")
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
          title: `Block the internet on ${nameOf(d)}?`,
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

/** The pictures are named by what they show. */
export const pictureOf = (d: Device) =>
  d.about?.kind === "home" ? "gadget" : (d.about?.kind ?? "unknown")

/** What a device is doing, in a few words. */
export const statusOf = (d: Device) =>
  heldBy(d)[0] ??
  (isOnline(d)
    ? "Online"
    : d.about?.last || d.seen
      ? `Here ${ago(d.about?.last ?? d.seen ?? 0)}`
      : "Not here")

/** Who or what this is, for someone who sees an unfamiliar name. */
export function DeviceAbout({
  device: d,
  today,
  others,
}: {
  device: Device
  today?: number
  /** The same device under another address. */
  others: Device[]
}) {
  const { isPending, block, unblock } = useDevice()
  const held = heldBy(d)
  const a = d.about
  const online = isOnline(d)
  const blocked = d.target === "REJECT"
  return (
    <section className="grid items-center gap-6 rounded-[1.75rem] border bg-card p-6 md:grid-cols-[260px_minmax(0,1fr)] md:gap-10 md:p-8">
      <Art
        name={pictureOf(d)}
        width={260}
        eager
        className={cn(
          "float mx-auto aspect-square w-52 object-contain transition-[filter,opacity] duration-700 md:w-full",
          !online && "opacity-60 grayscale-80"
        )}
      />
      <div className="grid grid-cols-1 gap-5">
        <div className="grid gap-2">
          <div className="flex min-h-6 flex-wrap items-center gap-2">
            <Badge variant={online ? "default" : "secondary"}>
              <Dot ok={online ? true : null} live={online} />
              {online ? "Online" : `Here ${ago(a?.last ?? d.seen ?? 0)}`}
            </Badge>
            {isNew(d) && <Badge>New</Badge>}
            {held.map((text) => (
              <Badge key={text} variant="destructive">
                {text}
              </Badge>
            ))}
          </div>
          <p className="max-w-xl text-pretty text-muted-foreground">
            {[
              (a?.what ?? d.vendor) && `${a?.what ?? d.vendor}.`,
              a?.apps.length && `Mostly used for ${listed(a.apps)}.`,
              others.length > 0 &&
                `Also here as ${listed(others.map((o) => o.ip))}, for example over Wi-Fi and cable.`,
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        </div>
        <Facts
          rows={[
            ["Used today", bytes(today)],
            ["Address", d.ip],
            !!d.mac && ["Hardware address", d.mac],
            [
              "Maker",
              d.vendor || (a?.private ? "Hidden by the device" : "Unknown"),
            ],
            ["First seen", a?.first ? day(a.first) : "–"],
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {!blocked && <PauseMenu device={d} by="clash" />}
          <PauseMenu device={d} by="pihole" />
          <Button
            variant={blocked ? "lime" : "destructive"}
            disabled={isPending}
            onClick={() => (blocked ? unblock(d) : void block(d))}
          >
            {!blocked && <BlockIcon />}
            {blocked ? "Unblock internet" : "Block internet"}
          </Button>
        </div>
      </div>
    </section>
  )
}

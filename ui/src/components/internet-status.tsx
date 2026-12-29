import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useConfirm } from "@/components/confirm"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CloudDownIcon,
  PauseIcon,
  ServerDownIcon,
  UploadIcon,
  WifiGoodIcon,
  WifiLowIcon,
  WifiOffIcon,
  type Icon,
} from "@/components/icons"
import { surface } from "@/components/panel"
import { isOnline, nameOf } from "@/components/device-about"
import { Button } from "@/components/ui/button"
import {
  queries,
  useAction,
  type Device,
  type Overview,
  type User,
} from "@/lib/api"
import { useQuery } from "@/lib/query"
import { hour, isPast, mbps } from "@/lib/format"
import { cn } from "@/lib/utils"

type Mood = "good" | "slow" | "down" | "paused"
type Message = {
  mood: Mood
  icon: Icon
  title: string
  text: string
  action?: ReactNode
}

const COLORS: Record<Mood, string> = {
  good: "bg-success/15 text-success",
  slow: "bg-warning/15 text-warning",
  down: "bg-destructive/15 text-destructive",
  paused: "bg-muted text-foreground",
}

const amount = (share: number) =>
  share > 0.9 ? "almost all" : share > 0.7 ? "most" : "a lot"

const minutes = (since: number) =>
  Math.max(0, Math.floor((Date.now() / 1000 - since) / 60))

const go = (
  to: "/settings/containers" | "/clash/nodes" | "/clash/connections",
  label: string
) => (
  <Button
    size="sm"
    variant="outline"
    nativeButton={false}
    render={<Link to={to} />}
  >
    {label}
  </Button>
)

/** The most important thing about the internet right now. */
function useMessage(o: Overview, devices: Device[]): Message {
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const { internet: i, clash, pihole } = o
  const called = (ip: string) => {
    const device = devices.find((d) => d.ip === ip)
    return device ? nameOf(device) : ip
  }
  const c = i.culprit
  const who = c ? called(c.ip) : ""

  if (!clash.up)
    return {
      mood: "down",
      icon: WifiOffIcon,
      title: "No internet",
      text: "Clash has stopped.",
      action: go("/settings/containers", "Start it"),
    }
  if (!pihole.up)
    return {
      mood: "down",
      icon: ServerDownIcon,
      title: "Websites aren't loading",
      text: "Pi-hole has stopped.",
      action: go("/settings/containers", "Start it"),
    }

  const pause = async () => {
    if (
      await confirm({
        title: `Pause ${who} for an hour?`,
        body: "It goes offline until then, unless you resume it.",
        action: "Pause",
      })
    )
      mutate({
        path: `/devices/${c!.ip}/pause`,
        body: { minutes: 60 },
        done: `${who} is paused`,
      })
  }
  const blame = c && (
    <>
      <Button size="sm" disabled={isPending} onClick={pause}>
        Pause {who}
      </Button>
      {go("/clash/connections", "Details")}
    </>
  )
  const lately = i.since && minutes(i.since)
  const length = lately ? ` It started ${lately} min ago.` : ""

  if (i.silent)
    return {
      mood: "down",
      icon: ServerDownIcon,
      title: "The VPN isn't responding",
      text: c
        ? `${who} is ${c.doing} and may be hogging the line.`
        : `It's either your provider or the VPN server.${length}`,
      action: blame || go("/clash/nodes", "Check nodes"),
    }
  if (i.slow && c)
    return {
      mood: "slow",
      icon: c.upload ? UploadIcon : CloudDownIcon,
      title: `${who} is slowing down the internet`,
      text: `It's ${c.doing}, using ${amount(c.share)} of your ${c.upload ? "upload" : "download"}.${length}`,
      action: blame,
    }
  if (i.slow)
    return {
      mood: "slow",
      icon: WifiLowIcon,
      title: "The internet is slow",
      text: `Nobody at home is using much, so it's your provider or the VPN server.${length}`,
      action: go("/clash/nodes", "Check nodes"),
    }

  const first = o.nodes[0]
  if (first?.alive === false && o.active && o.active !== first.name)
    return {
      mood: "slow",
      icon: ServerDownIcon,
      title: `${first.name} is down`,
      text: `You're on ${o.active} until it's back.`,
      action: go("/clash/nodes", "Check nodes"),
    }

  const byClash = devices.find((d) => d.paused_until && !isPast(d.paused_until))
  const byPihole = devices.find(
    (d) => d.dns_paused_until && !isPast(d.dns_paused_until)
  )
  const paused = byClash ?? byPihole
  if (paused)
    return {
      mood: "paused",
      icon: PauseIcon,
      title: byClash
        ? `${nameOf(paused)} is paused`
        : `DNS of ${nameOf(paused)} is paused`,
      text: `By ${byClash ? "Clash" : "Pi-hole"} until ${hour((byClash ? paused.paused_until : paused.dns_paused_until)!)}.`,
      action: (
        <Button
          size="sm"
          variant="outline"
          disabled={isPending}
          onClick={() =>
            mutate({
              path: `/devices/${paused.ip}/${byClash ? "pause" : "dns-pause"}`,
              body: { minutes: 0 },
            })
          }
        >
          Resume now
        </Button>
      ),
    }
  return {
    mood: "good",
    icon: WifiGoodIcon,
    title: "Internet is good",
    text: "No problems.",
  }
}

function UserRow({
  user: u,
  name,
  most,
  blamed,
}: {
  user: User
  name: string
  most: number
  blamed: boolean
}) {
  const up = u.up > u.down
  const Arrow = up ? ArrowUpIcon : ArrowDownIcon
  return (
    <li className="grid grid-cols-1 gap-1.5">
      <div className="flex items-center gap-3 text-[13px] leading-5">
        <span className="min-w-0 flex-1 truncate">
          {name}
          <span className="ml-2 text-muted-foreground">{u.doing}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 tabular-nums">
          <Arrow className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="sr-only">{up ? "Upload" : "Download"}</span>
          {mbps(Math.max(u.up, u.down)).toFixed(1)} Mbps
        </span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full origin-left rounded-full transition-[transform,background-color] duration-1000 ease-out",
            blamed ? "bg-warning" : "bg-foreground/70"
          )}
          style={{ transform: `scaleX(${(u.up + u.down) / most})` }}
        />
      </div>
    </li>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid">
      <dt className="text-[13px] leading-5 text-muted-foreground">{label}</dt>
      <dd className="text-sm leading-5 font-medium tabular-nums">{children}</dd>
    </div>
  )
}

/** How the internet is, whose fault it is when it's bad, and who is using it. */
export function InternetStatus({ o }: { o: Overview }) {
  const devices = useQuery(queries.devices).data?.devices ?? []
  const { mood, icon: Icon, title, text, action } = useMessage(o, devices)
  const { ms, usual, top, silent, slow, culprit } = o.internet
  const online = devices.filter(isOnline).length
  const most = Math.max(1, ...top.map((u) => u.up + u.down))
  return (
    <section
      className={cn(
        surface,
        "grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_400px]"
      )}
      aria-label="Internet"
    >
      <div className="flex gap-4 px-6 py-5">
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl transition-colors duration-500",
            COLORS[mood]
          )}
        >
          <Icon className="size-6" />
        </span>
        <div
          className="flex min-w-0 flex-1 flex-col items-start"
          aria-live="polite"
        >
          <h2 className="text-lg leading-6 font-semibold tracking-tight text-balance">
            {title}
          </h2>
          <p className="mt-1 text-sm leading-5 text-pretty text-muted-foreground">
            {text}
          </p>
          {action && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {action}
            </div>
          )}
          <dl className="mt-auto flex flex-wrap gap-x-8 gap-y-2 pt-4">
            <Fact label="Ping">
              {silent ? "None" : ms ? `${ms} ms` : "–"}
              {slow && usual && (
                <span className="font-normal text-muted-foreground">
                  {" "}
                  normally {usual}
                </span>
              )}
            </Fact>
            <Fact label="Online">
              {online} {online === 1 ? "device" : "devices"}
            </Fact>
            <Fact label="Connections">{o.connections}</Fact>
          </dl>
        </div>
      </div>
      <div className="min-h-46 border-t px-6 py-5 md:border-t-0 md:border-l">
        <h3 className="mb-3 text-[13px] leading-5 text-muted-foreground">
          Using the most right now
        </h3>
        {top.length ? (
          <ul className="grid grid-cols-1 gap-2">
            {top.map((u) => (
              <UserRow
                key={u.ip}
                user={u}
                name={nameOf(
                  devices.find((d) => d.ip === u.ip) ?? { ip: u.ip }
                )}
                most={most}
                blamed={mood !== "good" && u.ip === culprit?.ip}
              />
            ))}
          </ul>
        ) : (
          <p className="text-sm">Nobody</p>
        )}
      </div>
    </section>
  )
}

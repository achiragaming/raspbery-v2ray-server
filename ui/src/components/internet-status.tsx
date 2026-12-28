import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { useConfirm } from "@/components/confirm"
import {
  CircleCheckIcon,
  OctagonXIcon,
  SlowIcon,
  type Icon,
} from "@/components/icons"
import { surface } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Overview } from "@/lib/api"
import { mbps } from "@/lib/format"
import { cn } from "@/lib/utils"

type Mood = "good" | "slow" | "down"
type Message = {
  mood: Mood
  title: string
  /** What is going on, in words for someone who doesn't know what a node is. */
  text: string
  hint?: string
  to?: [path: "/settings/containers" | "/clash/nodes", label: string]
}

const LOOK: Record<Mood, [icon: Icon, color: string]> = {
  good: [CircleCheckIcon, "bg-success/15 text-success"],
  slow: [SlowIcon, "bg-warning/15 text-warning"],
  down: [OctagonXIcon, "bg-destructive/15 text-destructive"],
}
const percent = (part: number) => `${Math.round(part * 100)}%`

function explain(o: Overview, who: string): Message {
  const { internet: i, clash, pihole } = o
  const c = i.culprit
  const containers: Message["to"] = ["/settings/containers", "Open containers"]
  if (!clash.up)
    return {
      mood: "down",
      title: "No internet",
      text: "Clash isn't running. All devices go through it, so none of them gets online.",
      hint: "Start it under Containers.",
      to: containers,
    }
  if (!pihole.up)
    return {
      mood: "down",
      title: "Websites don't open",
      text: "Pi-hole isn't running. Devices ask it where every website is.",
      hint: "Start it under Containers.",
      to: containers,
    }
  if (i.silent)
    return {
      mood: "down",
      title: "The VPN doesn't answer",
      text: c
        ? `${who} is ${c.upload ? "uploading to" : "downloading from"} ${c.service} and may be using up the whole line.`
        : "Your internet line may be down, or the VPN server is.",
      hint: c
        ? undefined
        : "Check that your router is online. If it is, the VPN server has a problem.",
      to: ["/clash/nodes", "Test the VPN"],
    }
  if (i.slow && c)
    return {
      mood: "slow",
      title: "Internet is slow right now",
      text: `${who} is ${c.upload ? "uploading to" : "downloading from"} ${c.service} and takes ${percent(c.share)} of your ${c.upload ? "upload" : "download"}. Everyone else has to wait for it.`,
      hint: "It gets faster when that is done, or when you pause that device.",
    }
  if (i.slow)
    return {
      mood: "slow",
      title: "Internet is slow right now",
      text: "No device at home is the reason. Your internet line is slow, or the VPN server is busy.",
      hint: "Try another VPN server, or wait a few minutes.",
      to: ["/clash/nodes", "Test the VPN"],
    }
  const first = o.nodes[0]
  if (first?.alive === false && o.active && o.active !== first.name)
    return {
      mood: "slow",
      title: "Internet works, over a backup",
      text: `${first.name} is down, so everything goes over ${o.active} for now.`,
      hint: "It switches back by itself.",
    }
  return {
    mood: "good",
    title: "Internet works well",
    text: c
      ? `${who} is ${c.upload ? "uploading to" : "downloading from"} ${c.service} at ${mbps(c.rate).toFixed(1)} Mbps, and nobody else is slowed down.`
      : "Nothing is slowing it down.",
  }
}

/** How long the internet takes to answer, against what is usual here. */
function Response({ ms, usual }: { ms: number | null; usual: number | null }) {
  const times = ms && usual ? ms / usual : 1
  return (
    <div className="grid w-full content-center gap-2 sm:w-52">
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="text-muted-foreground">Response time</span>
        <span className="font-medium tabular-nums">
          {ms ? `${ms} ms` : "None"}
        </span>
      </div>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full origin-left rounded-full transition-[transform,background-color] duration-700",
            times > 2.5 ? "bg-warning" : "bg-success",
            !ms && "bg-destructive"
          )}
          style={{
            transform: `scaleX(${ms ? Math.min(1, Math.max(0.08, times / 6)) : 1})`,
          }}
        />
      </div>
      <span className="h-5 text-[13px] text-muted-foreground tabular-nums">
        {usual ? `Usually ${usual} ms. Lower is better.` : "Lower is better."}
      </span>
    </div>
  )
}

/** One look tells whether the internet is fine, and otherwise what is wrong and what helps. */
export function InternetStatus({ o }: { o: Overview }) {
  const devices = useQuery(queries.devices).data?.devices
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const c = o.internet.culprit
  const who = c
    ? c.name || devices?.find((d) => d.ip === c.ip)?.name || c.ip
    : ""
  const { mood, title, text, hint, to } = explain(o, who)
  const [Icon, color] = LOOK[mood]
  const pause = async () => {
    if (
      await confirm({
        title: `Pause ${who} for an hour?`,
        body: "It has no internet during that time. You can end it earlier under Common, Devices.",
        action: "Pause",
      })
    )
      mutate({
        path: `/devices/${c!.ip}/pause`,
        body: { minutes: 60 },
        done: `${who} is paused for an hour`,
      })
  }
  return (
    <section
      className={cn(
        surface,
        "min-h-32 flex-row flex-wrap items-center gap-x-8 gap-y-5 px-6 py-5"
      )}
      aria-live="polite"
    >
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl transition-colors duration-500",
            color
          )}
        >
          <Icon className="size-6" />
        </span>
        <div className="grid min-w-0 gap-1">
          <h2 className="text-lg leading-6 font-semibold tracking-tight">
            {title}
          </h2>
          <p className="text-sm leading-5 text-pretty">{text}</p>
          {hint && (
            <p className="text-[13px] leading-5 text-muted-foreground">
              {hint}
            </p>
          )}
          {(to || (mood !== "good" && c)) && (
            <div className="mt-2 flex flex-wrap gap-2">
              {mood !== "good" && c && (
                <Button size="sm" disabled={isPending} onClick={pause}>
                  Pause {who}
                </Button>
              )}
              {mood !== "good" && c && (
                <Button
                  size="sm"
                  variant="outline"
                  nativeButton={false}
                  render={<Link to="/clash/connections" />}
                >
                  See what it does
                </Button>
              )}
              {to && (
                <Button
                  size="sm"
                  variant="outline"
                  nativeButton={false}
                  render={<Link to={to[0]} />}
                >
                  {to[1]}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <Response
        ms={o.internet.silent ? null : o.internet.ms}
        usual={o.internet.usual}
      />
    </section>
  )
}

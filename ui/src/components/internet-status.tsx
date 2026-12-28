import { Link } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useConfirm } from "@/components/confirm"
import {
  CloudDownIcon,
  PauseIcon,
  ServerDownIcon,
  UploadIcon,
  WifiGoodIcon,
  WifiLowIcon,
  WifiOffIcon,
  type Icon,
} from "@/components/icons"
import { nameOf } from "@/components/device-about"
import { Button } from "@/components/ui/button"
import { useAction, type Device, type Overview } from "@/lib/api"
import { hour, isPast } from "@/lib/format"

export type Mood = "good" | "slow" | "down" | "paused"
type Message = {
  mood: Mood
  /** In two words or so, for the largest letters of the page. */
  head: [string, string]
  icon: Icon
  title: string
  text: string
  action?: ReactNode
}

const amount = (share: number) =>
  share > 0.9 ? "almost all" : share > 0.7 ? "most" : "a lot"

const minutes = (since: number) =>
  Math.max(0, Math.floor((Date.now() / 1000 - since) / 60))

const go = (
  to: "/settings/containers" | "/clash/nodes" | "/clash/connections",
  label: string
) => (
  <Button variant="secondary" nativeButton={false} render={<Link to={to} />}>
    {label}
  </Button>
)

/** The most important thing about the internet right now. */
export function useMessage(o: Overview, devices: Device[]): Message {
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
      head: ["No", "internet"],
      icon: WifiOffIcon,
      title: "No internet",
      text: "Clash has stopped.",
      action: go("/settings/containers", "Start it"),
    }
  if (!pihole.up)
    return {
      mood: "down",
      head: ["Websites", "are down"],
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
      <Button disabled={isPending} onClick={pause}>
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
      head: ["VPN is", "silent"],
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
      head: ["Internet", "is slow"],
      icon: c.upload ? UploadIcon : CloudDownIcon,
      title: `${who} is slowing down the internet`,
      text: `It's ${c.doing}, using ${amount(c.share)} of your ${c.upload ? "upload" : "download"}.${length}`,
      action: blame,
    }
  if (i.slow)
    return {
      mood: "slow",
      head: ["Internet", "is slow"],
      icon: WifiLowIcon,
      title: "The internet is slow",
      text: `Nobody at home is using much, so it's your provider or the VPN server.${length}`,
      action: go("/clash/nodes", "Check nodes"),
    }

  const first = o.nodes[0]
  if (first?.alive === false && o.active && o.active !== first.name)
    return {
      mood: "slow",
      head: ["Internet", "is good"],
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
      head: ["Internet", "is good"],
      icon: PauseIcon,
      title: byClash
        ? `${nameOf(paused)} is paused`
        : `DNS of ${nameOf(paused)} is paused`,
      text: `By ${byClash ? "Clash" : "Pi-hole"} until ${hour((byClash ? paused.paused_until : paused.dns_paused_until)!)}.`,
      action: (
        <Button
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
    head: ["Internet", "is good"],
    icon: WifiGoodIcon,
    title: "Internet is good",
    text: "No problems.",
  }
}

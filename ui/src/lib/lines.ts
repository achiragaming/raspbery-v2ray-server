import {
  PinIcon,
  ShareIcon,
  ShieldIcon,
  ZapIcon,
  type Icon,
} from "@/components/icons"
import type { ExtraLine, InternetLine, LineMode, Lines } from "@/lib/api"

export const extraLines = (all: Lines): ExtraLine[] =>
  all.lines
    .filter((l) => l.card)
    .map(({ name, card = "", address = "", router }) => ({
      name,
      card,
      address,
      router,
    }))

/** What is saved now, to change a part of it. */
export const savedLines = (all: Lines) => ({
  mode: all.mode,
  first: all.first,
  shares: Object.fromEntries(all.lines.map((l) => [l.name, l.share])),
  lines: extraLines(all),
})

export const isShared = (mode: LineMode) =>
  mode === "balance" || mode === "sticky"

export const sharePercent = (all: Lines, line: InternetLine) =>
  Math.round(
    (100 * line.share) / all.lines.reduce((sum, l) => sum + l.share, 0)
  )

export const LINE_MODES: {
  value: LineMode
  icon: Icon
  title: string
  text: string
}[] = [
  {
    value: "balance",
    icon: ShareIcon,
    title: "Share the load",
    text: "Connections are spread over all lines. Best for many devices or downloads.",
  },
  {
    value: "sticky",
    icon: PinIcon,
    title: "Share, one line per site",
    text: "Also spread, but a device stays on one line for each site. Best for games and calls.",
  },
  {
    value: "fastest",
    icon: ZapIcon,
    title: "Fastest line",
    text: "Everything uses the line with the lowest ping.",
  },
  {
    value: "backup",
    icon: ShieldIcon,
    title: "Backup",
    text: "One line does everything. The others take over when it fails.",
  },
]

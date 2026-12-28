import type { Device } from "@/lib/api"
import { routeName } from "@/lib/format"

export type Tone = "plain" | "warning" | "error"
export type Line = {
  id: string
  time: number
  tone: Tone
  /** A word on what this line is. */
  tag: string
  text: string
  /** Who it was for. */
  who?: string
  /** What came of it. */
  end?: string
}

export type Entry = { timestamp: number; message: string; prio: string | null }

const unquote = (s: string) => s.replace(/\\"/g, '"').replace(/\\\\/g, "\\")

/** Times repeat, so equal lines are told apart by counting them. */
function numbered(lines: Omit<Line, "id">[]): Line[] {
  const seen = new Map<string, number>()
  return lines.map((l) => {
    const key = `${l.time} ${l.tag} ${l.text}`
    const n = seen.get(key) ?? 0
    seen.set(key, n + 1)
    return { ...l, id: `${key} ${n}` }
  })
}

const names = (devices: Device[]) => {
  const all = new Map(devices.map((d) => [d.ip, d.name || d.ip]))
  return (ip: string) => all.get(ip) ?? ip
}

export function clashLines(text: string, devices: Device[]): Line[] {
  const name = names(devices)
  const lines = text.split("\n").flatMap((raw): Omit<Line, "id">[] => {
    const [, stamp, rest] = /^(\S+Z) (.*)$/.exec(raw.trimEnd()) ?? []
    if (!rest) return []
    const time = Date.parse(stamp) / 1000
    const [, level, quoted] =
      /^time="[^"]*" level=(\w+) msg="(.*)"$/.exec(rest) ?? []
    if (!level) return [{ time, tone: "plain", tag: "Start", text: rest }]
    const message = unquote(quoted)
    const tone: Tone =
      level === "error" || level === "fatal"
        ? "error"
        : level === "warning"
          ? "warning"
          : "plain"
    const [, protocol, source, host, , route] =
      /^\[(TCP|UDP)\] ([\d.]+):\d+\S* --> (\S+) (match .+ )?using (.+)$/.exec(
        message
      ) ?? []
    if (host)
      return [
        {
          time,
          tone,
          tag: protocol,
          text: host,
          who: name(source),
          end: routeName(route),
        },
      ]
    return [
      {
        time,
        tone,
        tag:
          tone === "error" ? "Error" : tone === "warning" ? "Warning" : "Info",
        text: message,
      },
    ]
  })
  return numbered(lines)
}

const VERBS: [RegExp, string][] = [
  [/^query\[(\w+)\] (\S+) from (\S+)$/, "Query"],
  [/^forwarded (\S+) to (\S+)$/, "Forwarded"],
  [/^(?:reply|validation) (\S+) is (.+)$/, "Reply"],
  [/^cached(?:-stale)? (\S+) is (.+)$/, "Cached"],
  [
    /^(?:gravity blocked|exactly denied|regex denied|exactly blacklisted|regex blacklisted|special domain) (\S+) is (.+)$/,
    "Blocked",
  ],
]

export function dnsLines(log: Entry[], devices: Device[]): Line[] {
  const name = names(devices)
  return numbered(
    log.map(({ timestamp: time, message }) => {
      for (const [pattern, tag] of VERBS) {
        const m = pattern.exec(message)
        if (!m) continue
        if (tag === "Query")
          return {
            time,
            tone: "plain",
            tag,
            text: m[2],
            who: name(m[3]),
            end: m[1],
          }
        return {
          time,
          tone: tag === "Blocked" ? "error" : "plain",
          tag,
          text: m[1],
          end: tag === "Forwarded" ? "to Clash" : m[2],
        }
      }
      return { time, tone: "plain", tag: "Info", text: message }
    })
  )
}

export const plainLines = (log: Entry[]): Line[] =>
  numbered(
    log.map(({ timestamp: time, message, prio }) => {
      const tone: Tone = /ERR|CRIT|ALERT|EMERG/.test(prio ?? "")
        ? "error"
        : /WARN/.test(prio ?? "")
          ? "warning"
          : "plain"
      return {
        time,
        tone,
        tag:
          tone === "error" ? "Error" : tone === "warning" ? "Warning" : "Info",
        text: message,
      }
    })
  )

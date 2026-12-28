export function bytes(value?: number | null) {
  let n = value ?? 0
  const units = ["B", "KB", "MB", "GB", "TB"]
  let i = 0
  while (n >= 1000 && i < units.length - 1) {
    n /= 1000
    i++
  }
  return `${i === 0 || n >= 100 ? Math.round(n) : n.toFixed(1)} ${units[i]}`
}

export const mbps = (bytesPerSecond: number) => (bytesPerSecond * 8) / 1e6

/** Bytes per second down and up, over the last few seconds. */
export function recent(samples: [number, number, number][] = []) {
  const last = samples.slice(-3)
  const mean = (at: 1 | 2) =>
    last.reduce((n, s) => n + s[at], 0) / Math.max(1, last.length)
  return [mean(1), mean(2)] as const
}

export const count = (n?: number | null) => (n ?? 0).toLocaleString("en")
export const many = (n: number, one: string) =>
  `${count(n)} ${n === 1 ? one : `${one}s`}`

/** Samples have no time. Theirs must look the same whenever and wherever it is shown. */
const timeless = (seconds: number) => !seconds

export function ago(seconds: number) {
  if (timeless(seconds)) return "5m ago"
  const s = Math.max(0, Date.now() / 1000 - seconds)
  if (s < 60) return "now"
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86400)}d ago`
}

export const isPast = (seconds: number) => seconds * 1000 < Date.now()

export const when = (seconds: number) =>
  timeless(seconds)
    ? "Jan 01, 00:00 AM"
    : new Date(seconds * 1000).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })

export const hour = (seconds: number) =>
  new Date(seconds * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })

export const day = (seconds: number) =>
  timeless(seconds)
    ? "Jan 01, 2026"
    : new Date(seconds * 1000).toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric",
      })

/** Clash writes a route as `VPN[N1]`. */
export const routeName = (path: string) =>
  path.replace(/\]$/, "").split("[").map(targetName).join(" → ")

export const clock = (seconds: number) =>
  timeless(seconds)
    ? "00:00:00 AM"
    : new Date(seconds * 1000).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })

const NAMES: Record<string, string> = {
  DEFAULT: "Default",
  DIRECT: "Direct",
  REJECT: "Block",
}

/** `N1/Second` is the node N1 over the line Second. */
export function targetName(target: string) {
  const [name, line] = target.split("/")
  const shown = NAMES[name] ?? name
  return line && line !== "All" ? `${shown} (${line})` : shown
}

/** From the first group to the exit, without the groups that only choose a line. */
export const pathName = (path: string[]) =>
  path
    .filter((p, i) => !p.endsWith("/All") && !path[i + 1]?.startsWith(`${p}/`))
    .map(targetName)
    .join(" → ")

export const isBlocked = (status: string) =>
  /GRAVITY|DENYLIST|REGEX|BLOCKED/.test(status)

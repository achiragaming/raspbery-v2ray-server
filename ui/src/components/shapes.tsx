import { useMemo, useState, type ReactNode } from "react"
import { bytes } from "@/lib/format"
import { cn } from "@/lib/utils"

const SHADES = [1, 0.62, 0.4, 0.26, 0.16, 0.1]
const shade = (i: number) =>
  `color-mix(in oklab, var(--chart-1) ${SHADES[Math.min(i, SHADES.length - 1)] * 100}%, var(--card))`

type Slice = { name: string; count: number }

/** The largest five, with the rest as one. */
function top(rows: Slice[], other = "Other") {
  const sorted = rows
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count)
  if (sorted.length <= SHADES.length) return sorted
  const rest = sorted.slice(SHADES.length - 1)
  return [
    ...sorted.slice(0, SHADES.length - 1),
    { name: other, count: rest.reduce((n, r) => n + r.count, 0) },
  ]
}

const R = 42
const ROUND = 2 * Math.PI * R

export function Donut({
  rows,
  label,
  format,
}: {
  rows: Slice[]
  label: string
  format: (n: number) => string
}) {
  const [over, setOver] = useState<number | null>(null)
  const slices = useMemo(() => top(rows), [rows])
  const total = slices.reduce((n, s) => n + s.count, 0)
  const parts = slices.map((s, i) => ({
    ...s,
    start: slices.slice(0, i).reduce((n, p) => n + p.count, 0) / total,
    part: s.count / total,
  }))
  const shown = over === null ? { name: label, count: total } : slices[over]
  return (
    <div className="flex items-center gap-8 px-6 pb-6 max-sm:flex-col">
      <div className="relative size-44 shrink-0">
        <svg
          viewBox="0 0 100 100"
          className="size-full -rotate-90"
          role="img"
          aria-label={label}
        >
          {parts.map((s, i) => (
            <circle
              key={s.name}
              cx="50"
              cy="50"
              r={R}
              fill="none"
              stroke={shade(i)}
              strokeWidth={over === i ? 13 : 10}
              strokeDasharray={`${Math.max(0.5, s.part * ROUND - (parts.length > 1 ? 1.5 : 0))} ${ROUND}`}
              strokeDashoffset={-s.start * ROUND}
              className="transition-[stroke-dasharray,stroke-dashoffset,stroke-width] duration-500"
              onPointerEnter={() => setOver(i)}
              onPointerLeave={() => setOver(null)}
            />
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <span className="font-display text-2xl font-semibold tracking-tight">
            {format(shown.count)}
          </span>
          <span className="mx-auto max-w-24 truncate text-xs text-muted-foreground">
            {shown.name}
          </span>
        </div>
      </div>
      <ul className="grid w-full min-w-0 flex-1 gap-1">
        {parts.map((s, i) => (
          <li
            key={s.name}
            onPointerEnter={() => setOver(i)}
            onPointerLeave={() => setOver(null)}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-full px-3 text-sm transition-colors",
              over === i && "bg-foreground/[0.07]"
            )}
          >
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ background: shade(i) }}
            />
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            <span className="text-muted-foreground tabular-nums">
              {(s.part * 100).toFixed(s.part < 0.1 ? 1 : 0)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Three quarters of a circle, filled as far as `part` says. */
export function Gauge({
  part,
  danger,
  children,
}: {
  part: number
  danger?: boolean
  children: ReactNode
}) {
  const arc = ROUND * 0.75
  return (
    <div className="relative mx-auto size-48">
      <svg viewBox="0 0 100 100" className="size-full rotate-135" aria-hidden>
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          stroke="var(--muted)"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${arc} ${ROUND}`}
        />
        <circle
          cx="50"
          cy="50"
          r={R}
          fill="none"
          stroke={danger ? "var(--destructive)" : "var(--chart-1)"}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${Math.max(0.01, Math.min(1, part)) * arc} ${ROUND}`}
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        {children}
      </div>
    </div>
  )
}

const hourName = (h: number) => `${String(h).padStart(2, "0")}:00`

/** The last seven days by the hour. The stronger, the more traffic. */
export function Heatmap({
  points,
}: {
  points: { t: number; down: number; up: number }[]
}) {
  const [over, setOver] = useState<{ t: number; size: number } | null>(null)
  const days = useMemo(() => {
    const rows = new Map<string, { t: number; size: number }[]>()
    for (const p of points) {
      const at = new Date(p.t * 1000)
      const key = at.toDateString()
      rows.set(key, [...(rows.get(key) ?? []), { t: p.t, size: p.down + p.up }])
    }
    return [...rows]
  }, [points])
  const most = Math.max(1, ...points.map((p) => p.down + p.up))
  return (
    <div className="px-6 pb-5">
      <div
        className="grid gap-1"
        role="img"
        aria-label="Traffic by day and hour"
      >
        {days.map(([day, hours]) => (
          <div key={day} className="flex items-center gap-1">
            <span className="w-10 shrink-0 text-xs text-muted-foreground">
              {new Date(day).toLocaleDateString([], { weekday: "short" })}
            </span>
            {hours.map((h) => (
              <span
                key={h.t}
                onPointerEnter={() => setOver(h)}
                onPointerLeave={() => setOver(null)}
                className="h-6 min-w-0 flex-1 rounded-md ring-foreground transition-shadow hover:ring-1"
                style={{
                  background: h.size
                    ? `color-mix(in oklab, var(--chart-1) ${8 + 92 * Math.sqrt(h.size / most)}%, var(--muted))`
                    : "var(--muted)",
                }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 flex pl-11 text-xs text-muted-foreground tabular-nums">
        {[0, 6, 12, 18].map((h) => (
          <span key={h} className="flex-1">
            {hourName(h)}
          </span>
        ))}
      </div>
      <p className="mt-3 h-5 text-[13px] text-muted-foreground tabular-nums">
        {over &&
          `${new Date(over.t * 1000).toLocaleString([], { weekday: "long", hour: "2-digit", minute: "2-digit" })}: ${bytes(over.size)}`}
      </p>
    </div>
  )
}

/** One bar split by size. */
export function Split({
  rows,
  format,
}: {
  rows: Slice[]
  format: (n: number) => string
}) {
  const slices = top(rows)
  const total = slices.reduce((n, s) => n + s.count, 0)
  return (
    <div className="grid gap-4 px-6 pb-6">
      <div className="flex h-10 gap-1">
        {slices.map((s, i) => (
          <span
            key={s.name}
            title={s.name}
            className="min-w-2 rounded-full transition-[flex-grow] duration-700 ease-fluid"
            style={{
              flexGrow: s.count / total,
              flexBasis: 0,
              background: shade(i),
            }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {slices.map((s, i) => (
          <li key={s.name} className="flex items-center gap-2">
            <span
              aria-hidden
              className="size-2 rounded-full"
              style={{ background: shade(i) }}
            />
            {s.name}
            <span className="text-muted-foreground tabular-nums">
              {format(s.count)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function MiniBars({
  values,
  label,
}: {
  values: number[]
  label: string
}) {
  const most = Math.max(1, ...values)
  return (
    <div
      className="flex h-full items-end gap-[3px]"
      role="img"
      aria-label={label}
    >
      {values.map((v, i) => (
        <span
          key={i}
          className="min-w-0 flex-1 rounded-full bg-chart-1 transition-[height] duration-500"
          style={{
            height: `${Math.max(4, (v / most) * 100)}%`,
            opacity: 0.2 + 0.8 * (v / most),
          }}
        />
      ))}
    </div>
  )
}

/** Download above the line, upload below it. */
export function TwoWay({
  points,
}: {
  points: { t: number; down: number; up: number }[]
}) {
  const [down, up] = [
    Math.max(1, ...points.map((p) => p.down)),
    Math.max(1, ...points.map((p) => p.up)),
  ]
  return (
    <div
      className="flex h-full gap-1"
      role="img"
      aria-label="Download and upload by hour"
    >
      {points.map((p) => (
        <span key={p.t} className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex h-3/5 items-end">
            <span
              className="w-full rounded-t-full bg-chart-1 transition-[height] duration-500"
              style={{ height: `${Math.max(3, (p.down / down) * 100)}%` }}
            />
          </span>
          <span className="h-2/5">
            <span
              className="block w-full rounded-b-full bg-chart-2 transition-[height] duration-500"
              style={{ height: `${Math.max(4, (p.up / up) * 100)}%` }}
            />
          </span>
        </span>
      ))}
    </div>
  )
}

/** A small ring, filled as far as `part` says. */
export function Ring({
  part,
  size = 52,
  color = "var(--chart-1)",
  children,
}: {
  part: number
  size?: number
  color?: string
  children?: ReactNode
}) {
  const r = 50 - 400 / size
  const round = 2 * Math.PI * r
  const full = Math.max(0, Math.min(1, part))
  return (
    <span
      className="relative grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 100 100"
        data-chart
        aria-hidden
        className="absolute inset-0 -rotate-90"
      >
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="color-mix(in srgb, var(--foreground) 14%, transparent)"
          strokeWidth={380 / size}
        />
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={380 / size}
          strokeLinecap="round"
          strokeDasharray={`${full * round} ${round}`}
          opacity={full ? 1 : 0}
          className="transition-[stroke-dasharray,opacity] duration-1000 ease-fluid"
        />
      </svg>
      <span className="relative text-xs font-medium tabular-nums">
        {children}
      </span>
    </span>
  )
}

/** A bar in parts of their own color, each as long as its share. */
export function Parts({
  parts,
  className,
}: {
  parts: { name: string; count: number; color: string }[]
  className?: string
}) {
  const total = parts.reduce((n, p) => n + p.count, 0)
  return (
    <span className={cn("flex h-2.5 gap-1", className)} aria-hidden>
      {total ? (
        parts.map((p) => (
          <span
            key={p.name}
            className="rounded-full transition-[flex-grow] duration-1000 ease-fluid"
            style={{
              flexGrow: p.count / total,
              flexBasis: p.count ? 6 : 0,
              marginRight: p.count ? 0 : -4,
              background: p.color,
            }}
          />
        ))
      ) : (
        <span className="flex-1 rounded-full bg-foreground/10" />
      )}
    </span>
  )
}

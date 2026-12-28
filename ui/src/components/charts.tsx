import { useId, useMemo, type ReactNode } from "react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import { bytes, count, isPast } from "@/lib/format"

const DAY = 86400
const still = import.meta.env.SSR
  ? { matches: true }
  : matchMedia("(prefers-reduced-motion: reduce)")

type Series = { key: string; name: string; color: string }
type Point = { t: number; [key: string]: number | null }

export const DOWN: Series = {
  key: "down",
  name: "Download",
  color: "var(--chart-1)",
}
export const UP: Series = { key: "up", name: "Upload", color: "var(--chart-2)" }
const QUERIES: Series = {
  key: "total",
  name: "Queries",
  color: "var(--chart-1)",
}
const BLOCKED: Series = {
  key: "blocked",
  name: "Blocked",
  color: "var(--chart-3)",
}

/** Fine slanted lines, so that a filled series isn't told by its color alone. */
export function Hatch({ id, color }: { id: string; color: string }) {
  return (
    <pattern
      id={id}
      width="6"
      height="6"
      patternUnits="userSpaceOnUse"
      patternTransform="rotate(45)"
    >
      <rect width="6" height="6" fill={color} fillOpacity="0.1" />
      <rect width="1.5" height="6" fill={color} fillOpacity="0.42" />
    </pattern>
  )
}

export function Key({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-full"
      style={{ background: color }}
    />
  )
}

const tip = (
  series: Series[],
  value: (n: number) => string,
  time: (t: number) => string
) => (
  <ChartTooltipContent
    labelFormatter={(_, p) => (p?.[0] ? time(p[0].payload.t) : "")}
    formatter={(n, key) => {
      const s = series.find((s) => s.key === key)!
      return (
        <div className="flex min-w-36 items-center gap-2">
          <Key color={s.color} />
          <span className="text-muted-foreground">{s.name}</span>
          <span className="ml-auto pl-3 font-medium tabular-nums">
            {value(Number(n))}
          </span>
        </div>
      )
    }}
  />
)

function Areas({
  label,
  points,
  series,
  time,
  tick = time,
  ticks,
  value,
  axis = value,
  width = 44,
  least = 1,
}: {
  label: string
  points: Point[]
  series: Series[]
  time: (t: number) => string
  tick?: (t: number) => string
  ticks?: number[]
  value: (n: number) => string
  axis?: (n: number) => string
  width?: number
  /** The axis goes at least this high. */
  least?: number
}) {
  const id = useId()
  const marks = steps(points, series, least)
  return (
    <ChartContainer
      config={{}}
      className="aspect-auto h-60 w-full"
      aria-label={label}
    >
      <AreaChart
        data={points}
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
      >
        <defs>
          {series.slice(0, 1).map((s) => (
            <Hatch key={s.key} id={id + s.key} color={s.color} />
          ))}
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="t"
          type="number"
          domain={["dataMin", "dataMax"]}
          ticks={ticks}
          tickFormatter={tick}
          tickLine={false}
          axisLine={false}
          tickMargin={10}
          minTickGap={40}
        />
        <YAxis
          width={width}
          tickLine={false}
          axisLine={false}
          ticks={marks}
          domain={[0, marks[4]]}
          tickFormatter={axis}
        />
        <ChartTooltip
          isAnimationActive={false}
          content={tip(series, value, time)}
        />
        {series.map((s, i) => (
          <Area
            key={s.key}
            dataKey={s.key}
            type="monotone"
            stroke={s.color}
            strokeWidth={2}
            fill={i ? s.color : `url(#${id + s.key})`}
            fillOpacity={i ? 0.08 : 1}
            activeDot={{
              r: 5,
              strokeWidth: 2,
              stroke: "var(--card)",
              fill: s.color,
            }}
            animationDuration={600}
            animationEasing="ease-out"
            isAnimationActive={!still.matches}
          />
        ))}
      </AreaChart>
    </ChartContainer>
  )
}

/** Four even steps of 1, 2, 2.5 or 5 that reach past the highest point. */
function steps(points: Point[], series: Series[], least: number) {
  const top = points.reduce(
    (max, p) => series.reduce((m, s) => Math.max(m, p[s.key] ?? 0), max),
    least
  )
  const size = 10 ** Math.floor(Math.log10(top / 4))
  const step = [1, 2, 2.5, 5, 10]
    .map((n) => n * size)
    .find((n) => n * 4 >= top)!
  return [0, 1, 2, 3, 4].map((i) => i * step)
}

const DATE = { month: "short", day: "numeric" } as const
const TIME = { hour: "2-digit", minute: "2-digit" } as const
const print = (t: number, style: Intl.DateTimeFormatOptions) =>
  new Date(t * 1000).toLocaleString([], style)

function Timeline({
  points,
  ...rest
}: Omit<Parameters<typeof Areas>[0], "time" | "tick" | "ticks">) {
  const step = points.length > 1 ? points[1].t - points[0].t : 3600
  const long = step * points.length > DAY * 1.1
  const midnights = points
    .filter(({ t }) => new Date(t * 1000).getHours() === 0)
    .map((p) => p.t)
  return (
    <Areas
      points={points}
      ticks={long && step < DAY ? midnights : undefined}
      time={(t) =>
        print(t, step >= DAY ? DATE : long ? { ...DATE, ...TIME } : TIME)
      }
      tick={(t) => print(t, long ? DATE : TIME)}
      {...rest}
    />
  )
}

/** What is still to come stays empty. */
export function UsageChart({
  points,
  series = [DOWN, UP],
}: {
  points: { t: number; down: number; up: number }[]
  series?: Series[]
}) {
  return (
    <Timeline
      label="Data used over time"
      points={points.map((p) =>
        isPast(p.t) ? p : { t: p.t, down: null, up: null }
      )}
      series={series}
      value={bytes}
      axis={(n) => (n ? bytes(n) : "0")}
      width={60}
      least={1e6}
    />
  )
}

/** One bar for each day, download under upload. */
export function DayBars({
  points,
  series = [DOWN, UP],
}: {
  points: { t: number; down: number; up: number }[]
  series?: Series[]
}) {
  const days = useMemo(() => {
    const found = new Map<string, { t: number; down: number; up: number }>()
    for (const p of points) {
      const key = new Date(p.t * 1000).toDateString()
      const d = found.get(key) ?? { t: p.t, down: 0, up: 0 }
      d.down += p.down
      d.up += p.up
      found.set(key, d)
    }
    return [...found.values()]
  }, [points])
  const marks = steps(
    days.map((d) => ({
      t: d.t,
      sum: series.reduce((n, s) => n + (d[s.key as "down" | "up"] ?? 0), 0),
    })),
    [{ key: "sum", name: "", color: "" }],
    1e6
  )
  return (
    <ChartContainer
      config={{}}
      className="aspect-auto h-60 w-full"
      aria-label="Data used by day"
    >
      <BarChart
        data={days}
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
        barCategoryGap="24%"
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="t"
          tickFormatter={(t) => print(t, DATE)}
          tickLine={false}
          axisLine={false}
          tickMargin={10}
          minTickGap={32}
        />
        <YAxis
          width={60}
          tickLine={false}
          axisLine={false}
          ticks={marks}
          domain={[0, marks[4]]}
          tickFormatter={(n) => (n ? bytes(n) : "0")}
        />
        <ChartTooltip
          isAnimationActive={false}
          cursor={{ fill: "var(--foreground)", opacity: 0.05, radius: 10 }}
          content={tip(series, bytes, (t) =>
            print(t, { weekday: "long", ...DATE })
          )}
        />
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            stackId="day"
            fill={s.color}
            stroke="var(--card)"
            strokeWidth={1.5}
            maxBarSize={36}
            radius={i === series.length - 1 ? [8, 8, 0, 0] : 0}
            animationDuration={600}
            animationEasing="ease-out"
            isAnimationActive={!still.matches}
          />
        ))}
      </BarChart>
    </ChartContainer>
  )
}

export type History = { timestamp: number; total: number; blocked: number }[]

/** About fifty points, whatever the range. */
export function buckets(history: History, days: number) {
  const step = days * 1800
  const found = new Map<number, { t: number; total: number; blocked: number }>()
  for (const h of history) {
    const t = Math.floor(h.timestamp / step) * step
    const b = found.get(t) ?? { t, total: 0, blocked: 0 }
    b.total += h.total
    b.blocked += h.blocked
    found.set(t, b)
  }
  return [...found.values()].sort((a, b) => a.t - b.t)
}

export function LookupChart({
  history,
  days,
}: {
  history: History
  days: number
}) {
  const points = useMemo(() => buckets(history, days), [history, days])
  return (
    <Timeline
      label="DNS queries over time"
      points={points}
      series={[QUERIES, BLOCKED]}
      value={count}
      axis={(n) => (n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n))}
      least={4}
    />
  )
}

/** Fills its box from edge to edge, without axes. */
export function MiniArea({
  values,
  label,
  className,
  line = 2,
}: {
  values: number[]
  label: string
  className?: string
  line?: number
}) {
  const id = useId()
  const top = Math.max(...values, 1e-9)
  const list = values.length > 1 ? values : [0, 0]
  const points = list.map(
    (v, i) =>
      `${((i / (list.length - 1)) * 100).toFixed(2)},${(38 - (v / top) * 35).toFixed(2)}`
  )
  return (
    <svg
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      className={className}
      role="img"
      aria-label={label}
    >
      <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.32" />
        <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0" />
      </linearGradient>
      <path d={`M0,40 L${points.join(" L")} L100,40 Z`} fill={`url(#${id})`} />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="var(--chart-1)"
        strokeWidth={line}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

export function Sparkline({
  values,
  label,
}: {
  values: number[]
  label: string
}) {
  if (values.length < 2) return <span className="h-7 w-24" />
  return (
    <MiniArea
      values={values}
      label={label}
      className="h-7 w-24 shrink-0 rounded-sm"
      line={1.75}
    />
  )
}

export type Ranked = {
  id?: string
  name: string
  count: number
  detail?: ReactNode
}

export function Ranking({
  rows,
  format = count,
  onPick,
  action,
}: {
  rows: Ranked[]
  format?: (n: number) => string
  onPick?: (row: Ranked) => void
  action?: (row: Ranked) => ReactNode
}) {
  const top = Math.max(1, ...rows.map((r) => r.count))
  return (
    <ul className="grid gap-1 px-4 pb-4">
      {rows.map((r) => {
        const line = (
          <>
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 min-w-2 rounded-full bg-foreground/[0.07] transition-[width,background-color] duration-500 ease-fluid group-hover:bg-lime-soft"
              style={{ width: `${(r.count / top) * 100}%` }}
            />
            <span className="relative min-w-0 flex-1 truncate" title={r.name}>
              {r.name}
            </span>
            {r.detail && (
              <span className="relative shrink-0 text-[13px] text-muted-foreground tabular-nums">
                {r.detail}
              </span>
            )}
            <span className="relative shrink-0 tabular-nums">
              {format(r.count)}
            </span>
          </>
        )
        const box =
          "group relative flex h-10 min-w-0 flex-1 items-center gap-4 rounded-full px-4 text-left text-sm outline-none focus-visible:underline"
        return (
          <li key={r.id ?? r.name} className="flex items-center gap-1">
            {onPick ? (
              <button type="button" className={box} onClick={() => onPick(r)}>
                {line}
              </button>
            ) : (
              <div className={box}>{line}</div>
            )}
            {action?.(r)}
          </li>
        )
      })}
    </ul>
  )
}

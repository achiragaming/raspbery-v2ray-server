import { Link } from "@tanstack/react-router"
import { Key, MiniArea } from "@/components/charts"
import { Fact } from "@/components/device-about"
import { WorkflowIcon } from "@/components/icons"
import { OptionSelect } from "@/components/option-select"
import { Dot, Load, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  queries,
  useAction,
  type InternetLine,
  type LineMode,
  type Lines,
  type Overview,
  type Place,
  type Seconds,
} from "@/lib/api"
import { bytes, mbps, recent } from "@/lib/format"
import { isShared, LINE_MODES, savedLines, sharePercent } from "@/lib/lines"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

const countries = new Intl.DisplayNames("en", { type: "region" })

function where({ city, country }: Place) {
  const name = /^[A-Z]{2}$/.test(country) ? countries.of(country) : ""
  return [city !== name && city, name].filter(Boolean).join(", ") || "Unknown"
}

const STRENGTH = [100, 50, 28, 16]
const colorOf = (i: number) =>
  `color-mix(in oklab, var(--chart-1) ${STRENGTH[Math.min(i, STRENGTH.length - 1)]}%, var(--card))`

const okay = (line: InternetLine) =>
  line.error ? false : line.delay ? true : null

function LineRow({
  line,
  color,
  badge,
  samples,
  today,
}: {
  line: InternetLine
  color?: string
  badge?: string
  samples: Seconds
  today: number
}) {
  const [down, up] = recent(samples)
  return (
    <li className="grid items-center gap-x-6 gap-y-3 px-6 py-4 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_26rem]">
      <div className="grid min-w-0 gap-0.5">
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <Dot ok={okay(line)} />
          <span className="truncate font-medium">{line.name}</span>
          {color && <Key color={color} />}
          {badge && <Badge variant="secondary">{badge}</Badge>}
        </span>
        <span
          className={cn(
            "truncate text-[13px] text-muted-foreground tabular-nums",
            line.error && "text-destructive"
          )}
          title={line.error ?? undefined}
        >
          {line.error ??
            [line.card, `Router ${line.router}`].filter(Boolean).join(", ")}
        </span>
      </div>
      <MiniArea
        label={`Traffic on ${line.name}`}
        className="h-10 w-full rounded-sm max-lg:hidden"
        values={samples.map((s) => s[1] + s[2])}
      />
      <dl className="grid grid-cols-4 gap-3 tabular-nums">
        {[
          ["Ping", line.delay ? String(line.delay) : "–", "ms"],
          ["Down", mbps(down).toFixed(1), "Mbps"],
          ["Up", mbps(up).toFixed(1), "Mbps"],
          ["Today", bytes(today), ""],
        ].map(([name, value, unit]) => (
          <div key={name} className="grid min-w-0">
            <dt className="text-[13px] leading-5 whitespace-nowrap text-muted-foreground max-sm:text-xs max-sm:leading-5">
              {name}
              {unit && <span className="sm:hidden"> {unit}</span>}
            </dt>
            <dd className="truncate text-sm leading-5 font-medium">
              {value}
              {unit && (
                <span className="font-normal text-muted-foreground max-sm:hidden">
                  {" "}
                  {unit}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  )
}

/** How much of something each line does, as one bar. */
function Balance({ label, parts }: { label: string; parts: number[] }) {
  const total = parts.reduce((sum, n) => sum + n, 0)
  const shares = parts.map((n) => (total ? Math.round((100 * n) / total) : 0))
  return (
    <div className="grid gap-2">
      <div className="flex justify-between text-[13px] leading-5">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {total ? shares.map((n) => `${n}%`).join(" / ") : "–"}
        </span>
      </div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted">
        {total > 0 &&
          parts.map((n, i) => (
            <span
              key={i}
              className="transition-[flex-grow] duration-700"
              style={{ flexGrow: n / total, background: colorOf(i) }}
            />
          ))}
      </div>
    </div>
  )
}

function badgeOf(all: Lines, line: InternetLine) {
  if (all.lines.length === 1 || isShared(all.mode)) return undefined
  return line.used ? "In use" : "Standby"
}

/** The ways out to the internet, what each one carries, and who websites think you are. */
export function InternetLines({ o }: { o: Overview }) {
  const query = useQuery(queries.lines)
  const live = useQuery(queries.live).data
  const usage = useQuery(queries.usage(1)).data
  const cards = useQuery({ ...queries.cards, staleTime: Infinity }).data
  const { mutate, isPending } = useAction()
  const { seen, home } = o.exit
  const same = !!seen && seen.address === home?.address
  return (
    <Load query={query}>
      {(all) => {
        const many = all.lines.length > 1
        const lines = all.lines.map((l, i) =>
          i ? l : { ...l, card: cards?.find((c) => c.main)?.name }
        )
        const samples = lines.map((l) => live?.lines[l.name] ?? [])
        const today = lines.map((l) => {
          const used = usage?.lines.find((u) => u.name === l.name)
          return used ? used.down + used.up : 0
        })
        const up = lines.filter((l) => !l.error).length
        return (
          <Panel
            title="Internet lines"
            detail={many && `${up} of ${lines.length} working`}
            flush
            actions={
              <>
                {many && (
                  <OptionSelect
                    label="How the lines are used"
                    className="w-52"
                    value={all.mode}
                    disabled={isPending}
                    options={LINE_MODES.map((m) => ({
                      value: m.value,
                      label: m.title,
                    }))}
                    onChange={(mode) =>
                      mutate({
                        path: "/lines",
                        method: "PUT",
                        body: { ...savedLines(all), mode: mode as LineMode },
                        done: `${LINE_MODES.find((m) => m.value === mode)!.title} is on`,
                      })
                    }
                  />
                )}
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={<Link to="/clash/lines" />}
                >
                  {many ? "Edit lines" : "Add line"}
                </Button>
                <Button
                  nativeButton={false}
                  render={<Link to="/clash/diagram" />}
                >
                  <WorkflowIcon />
                  Open diagram
                </Button>
              </>
            }
          >
            <ul className="divide-y border-t">
              {lines.map((l, i) => (
                <LineRow
                  key={l.name}
                  line={l}
                  color={many ? colorOf(i) : undefined}
                  badge={badgeOf(all, l)}
                  samples={samples[i]}
                  today={today[i]}
                />
              ))}
            </ul>
            {many && (
              <div
                className={cn(
                  "grid gap-x-8 gap-y-4 border-t px-6 py-4",
                  isShared(all.mode) ? "md:grid-cols-3" : "md:grid-cols-2"
                )}
              >
                {isShared(all.mode) && (
                  <Balance
                    label="Share you set"
                    parts={lines.map((l) => sharePercent(all, l))}
                  />
                )}
                <Balance
                  label="Traffic now"
                  parts={samples.map((s) => {
                    const [down, up] = recent(s)
                    return down + up
                  })}
                />
                <Balance label="Traffic today" parts={today} />
              </div>
            )}
            <dl className="grid grid-cols-1 border-t sm:grid-cols-2 lg:grid-cols-4 lg:[&>*+*]:border-l">
              <Fact label="Websites see">
                {seen?.address ?? "–"}
                {same && (
                  <span className="text-destructive"> (not hidden)</span>
                )}
              </Fact>
              <Fact label="Location">{seen ? where(seen) : "–"}</Fact>
              <Fact label="Provider">{seen?.provider || "–"}</Fact>
              <Fact label="Your own address">
                {home ? `${home.address} (${where(home)})` : "–"}
              </Fact>
            </dl>
          </Panel>
        )
      }}
    </Load>
  )
}

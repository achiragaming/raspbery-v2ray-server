import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState, type ReactNode } from "react"
import {
  DayBars,
  DOWN,
  Ranking,
  UP,
  UsageChart,
  type Ranked,
} from "@/components/charts"
import { FormDialog, TextField } from "@/components/form"
import { OptionSelect } from "@/components/option-select"
import { SettingsIcon } from "@/components/icons"
import { Blank, ChartPanel, Load, Page, Panel } from "@/components/panel"
import { Replay } from "@/components/replay"
import { Rolling } from "@/components/rolling"
import { Segments } from "@/components/segments"
import { Donut, Gauge, Heatmap, Split } from "@/components/shapes"
import { Button } from "@/components/ui/button"
import { RowMenu } from "@/components/row-menu"
import { queries, type Usage } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { bytes, targetName } from "@/lib/format"
import { useSiteRule } from "@/lib/site-rule"

const GB = 1e9
const day = (t: number) =>
  new Date(t * 1000).toLocaleDateString([], { month: "short", day: "numeric" })

function Plan({ usage: u }: { usage: Usage }) {
  const limit = u.plan.gb * GB
  if (!limit) return null
  const part = u.plan_used / limit
  return (
    <Panel title="Data plan" detail={`Since ${day(u.plan_since)}`} flush>
      <Gauge part={part} danger={part >= 0.9}>
        <span className="font-display text-4xl font-semibold tracking-tight">
          {(part * 100).toFixed(0)}%
        </span>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {bytes(u.plan_used)} of {bytes(limit)}
        </span>
      </Gauge>
    </Panel>
  )
}

function Parts({ title, rows }: { title: string; rows: Ranked[] }) {
  return (
    <Panel title={title} flush>
      {rows.some((r) => r.count) ? (
        <Donut rows={rows} label="Total" format={bytes} />
      ) : (
        <Blank>No data yet</Blank>
      )}
    </Panel>
  )
}

type TopProps = {
  title: string
  rows: Ranked[]
  onPick?: (row: Ranked) => void
  action?: (row: Ranked) => ReactNode
}

function Top({ title, rows, ...rest }: TopProps) {
  const list = rows.filter((r) => r.count > 0).slice(0, 10)
  return (
    <Panel title={title} flush>
      {list.length ? (
        <Ranking format={bytes} rows={list} {...rest} />
      ) : (
        <Blank>No data yet</Blank>
      )}
    </Panel>
  )
}

const SERIES = [[DOWN, UP], [DOWN], [UP]]
const size = (u: { down: number; up: number }) => u.down + u.up

function Traffic() {
  const [days, setDays] = useState(1)
  const [device, setDevice] = useState("")
  const [node, setNode] = useState("")
  const [line, setLine] = useState("")
  const [shown, setShown] = useState(0)
  const siteRule = useSiteRule()
  const query = useQuery(queries.usage(days, { device, node, line }))
  const everyone = useQuery(queries.usage(days)).data
  const devices = useQuery(queries.devices).data?.devices ?? []
  const names = new Map(devices.map((d) => [d.ip, d.name || d.ip]))
  const label = (ip: string) => names.get(ip) ?? (ip || "Other")
  const keep = query.data?.history_days ?? 30
  const ranges: [number, string][] = [
    [1, "Today"],
    [7, "7 days"],
    [30, "30 days"],
    [keep, `${keep} days`],
  ]
  const lines = everyone?.lines.filter((l) => l.name) ?? []
  const named = (list: Usage["nodes"]) =>
    list.map((r) => ({
      id: r.name,
      name: r.name ? targetName(r.name) : "Other",
      count: size(r),
    }))
  const known = (everyone?.devices ?? []).filter((d) => d.ip)
  return (
    <Page
      title="Traffic"
      actions={
        <>
          <Segments
            label="Period"
            value={days}
            onChange={setDays}
            options={ranges.filter(
              ([d], i) => d <= keep && ranges.findIndex(([o]) => o === d) === i
            )}
          />
          <FormDialog
            title="Usage settings"
            action="Save"
            trigger={(open) => (
              <Button
                variant="secondary"
                size="icon"
                aria-label="Data plan and history"
                title="Data plan and history"
                disabled={!query.data}
                onClick={open}
              >
                <SettingsIcon />
              </Button>
            )}
            submit={(data) => ({
              path: "/usage",
              method: "PUT",
              body: {
                plan: {
                  gb: Number(data.get("gb")),
                  day: Number(data.get("day")),
                },
                history_days: Number(data.get("history")),
              },
              done: "Settings saved",
            })}
          >
            <TextField
              label="Data plan (GB per month)"
              name="gb"
              type="number"
              min={0}
              max={100000}
              required
              defaultValue={query.data?.plan.gb}
              hint="0 for no limit"
            />
            <TextField
              label="Plan renews on day"
              name="day"
              type="number"
              min={1}
              max={28}
              required
              defaultValue={query.data?.plan.day}
            />
            <TextField
              label="Keep history (days)"
              name="history"
              type="number"
              min={1}
              max={90}
              required
              defaultValue={keep}
            />
          </FormDialog>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <OptionSelect
          label="Device"
          className="w-48"
          value={device}
          onChange={setDevice}
          options={[
            { value: "", label: "All devices" },
            ...known.map((d) => ({ value: d.ip, label: label(d.ip) })),
          ]}
        />
        <OptionSelect
          label="Node"
          className="w-40"
          value={node}
          onChange={setNode}
          options={[
            { value: "", label: "All nodes" },
            ...(everyone?.nodes ?? [])
              .filter((n) => n.name)
              .map((n) => ({ value: n.name, label: targetName(n.name) })),
          ]}
        />
        {lines.length > 1 && (
          <OptionSelect
            label="Internet line"
            className="w-36"
            value={line}
            onChange={setLine}
            options={[
              { value: "", label: "All lines" },
              ...lines.map((l) => ({ value: l.name, label: l.name })),
            ]}
          />
        )}
      </div>
      <Load query={query}>
        {(u) => {
          const [down, up] = u.total
          return (
            <>
              <ChartPanel
                picked={shown}
                onPick={setShown}
                figures={[
                  {
                    label: "Total",
                    value: <Rolling value={down + up} format={bytes} />,
                  },
                  {
                    label: DOWN.name,
                    color: DOWN.color,
                    value: <Rolling value={down} format={bytes} />,
                  },
                  {
                    label: UP.name,
                    color: UP.color,
                    value: <Rolling value={up} format={bytes} />,
                  },
                ]}
              >
                {days === 1 ? (
                  <UsageChart points={u.points} series={SERIES[shown]} />
                ) : (
                  <DayBars points={u.points} series={SERIES[shown]} />
                )}
              </ChartPanel>
              {days === 1 && <Replay points={u.points} />}
              <div className="grid gap-5 lg:grid-cols-2">
                <Parts title="Nodes" rows={named(u.nodes)} />
                {u.plan.gb > 0 && <Plan usage={u} />}
                {days === 7 && (
                  <Panel title="By hour" flush>
                    <Heatmap points={u.points} />
                  </Panel>
                )}
                {lines.length > 1 && (
                  <Panel title="Internet lines" flush>
                    <Split rows={named(u.lines)} format={bytes} />
                  </Panel>
                )}
                {!device && (
                  <Top
                    title="Devices"
                    rows={u.devices.map((r) => ({
                      id: r.ip,
                      name: label(r.ip),
                      count: size(r),
                    }))}
                    onPick={(r) => r.id && setDevice(r.id)}
                  />
                )}
                <Top
                  title="Sites"
                  rows={u.sites.map((r) => ({
                    name: r.name || "Other",
                    count: size(r),
                  }))}
                  action={(r) =>
                    r.name === "Other" ? (
                      <span className="size-8 shrink-0" />
                    ) : (
                      <RowMenu label={r.name} items={siteRule(r.name)} />
                    )
                  }
                />
              </div>
            </>
          )
        }}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/clash/traffic")({
  loader: load([queries.usage(1), queries.devices, queries.live]),
  component: Traffic,
})

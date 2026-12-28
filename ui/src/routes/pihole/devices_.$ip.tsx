import { DeviceAbout } from "@/components/device-about"
import { DeviceGroups } from "@/components/device-groups"
import { Link, createFileRoute } from "@tanstack/react-router"
import { ArrowLeftIcon } from "@/components/icons"
import { useContext, useState } from "react"
import { LookupChart, Ranking } from "@/components/charts"
import { AreaField, Labelled, text } from "@/components/form"
import { Blank, ChartPanel, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Segments } from "@/components/segments"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { queries, useAction, type DeviceDns, type DnsMode } from "@/lib/api"
import { load } from "@/lib/load"
import { Sampling, useQuery } from "@/lib/query"
import { ago, count } from "@/lib/format"
import { cn } from "@/lib/utils"

type Wanted = {
  mode: DnsMode
  blocked: string[]
  allowed: string[]
  lists: number[]
}

const words = (data: FormData, name: string) =>
  text(data, name)
    .split(/[\s,]+/)
    .filter(Boolean)
const wanted = (d: DeviceDns): Wanted => ({
  mode: d.mode,
  blocked: d.blocked,
  allowed: d.allowed,
  lists: d.lists.filter((l) => l.on).map((l) => l.id),
})

function Filtering({ ip, dns }: { ip: string; dns: DeviceDns }) {
  const [mode, setMode] = useState(dns.mode)
  const run = useAction()
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const old = wanted(dns)
        const own =
          mode === "off" ? old : { ...old, allowed: words(data, "allowed") }
        const body =
          mode === "normal"
            ? {
                ...own,
                blocked: words(data, "blocked"),
                lists: data.getAll("lists").map(Number),
              }
            : own
        run.mutate({
          path: `/devices/${ip}/dns`,
          method: "PUT",
          body: { ...body, mode },
          done: "Saved",
        })
      }}
    >
      <Panel
        title="Blocking"
        footer={
          <Button type="submit" disabled={run.isPending}>
            Save
          </Button>
        }
      >
        <div className="grid gap-5">
          <div className="flex">
            <Segments
              label="Blocking"
              value={mode}
              onChange={setMode}
              options={[
                ["normal", "On"],
                ["off", "Off"],
                ["only", "Allowed only"],
              ]}
            />
          </div>
          <div className={cn("grid gap-5", mode === "off" && "hidden")}>
            <AreaField
              label="Allowed domains"
              name="allowed"
              rows={4}
              defaultValue={dns.allowed.join("\n")}
              placeholder="example.com"
            />
          </div>
          <div className={cn("grid gap-5", mode !== "normal" && "hidden")}>
            <AreaField
              label="Blocked domains"
              name="blocked"
              rows={4}
              defaultValue={dns.blocked.join("\n")}
              placeholder="tiktok.com"
            />
            {dns.lists.length > 0 && (
              <Labelled label="Extra lists">
                <div className="grid gap-2">
                  {dns.lists.map((l) => (
                    <label
                      key={l.id}
                      className="flex items-center gap-2 text-sm"
                    >
                      <Checkbox
                        name="lists"
                        value={String(l.id)}
                        defaultChecked={l.on}
                      />
                      <span className="min-w-0 truncate" title={l.address}>
                        {l.comment || l.address}
                      </span>
                    </label>
                  ))}
                </div>
              </Labelled>
            )}
          </div>
        </div>
      </Panel>
    </form>
  )
}

function Sites({
  ip,
  days,
  dns,
}: {
  ip: string
  days: number
  dns?: DeviceDns
}) {
  const query = useQuery(queries.deviceQueries(ip, days))
  const [show, setShow] = useState("all")
  const [search, setSearch] = useState("")
  const { mutate } = useAction()
  const set = (change: Partial<Wanted>, done: string) =>
    dns &&
    mutate({
      path: `/devices/${ip}/dns`,
      method: "PUT",
      body: { ...wanted(dns), ...change },
      done,
    })
  const menu = (site: string) => {
    if (!dns) return []
    const without = (list: string[]) => list.filter((d) => d !== site)
    const block = () =>
      set(
        {
          blocked:
            dns.mode === "only"
              ? without(dns.blocked)
              : [...without(dns.blocked), site],
          allowed: without(dns.allowed),
          mode: dns.mode === "off" ? "normal" : dns.mode,
        },
        `${site} blocked`
      )
    const allow = () =>
      set(
        {
          allowed: [...without(dns.allowed), site],
          blocked: without(dns.blocked),
        },
        `${site} allowed`
      )
    return [
      { label: "Block on this device", run: block },
      { label: "Allow on this device", run: allow },
      {
        label: "Block everywhere",
        run: () =>
          mutate({
            path: "/pihole/domains/deny/regex",
            body: {
              domain: `(\\.|^)${site.replaceAll(".", "\\.")}$`,
              comment: site,
              groups: [0],
              enabled: true,
            },
            done: `${site} blocked everywhere`,
          }),
      },
    ]
  }
  return (
    <Panel
      title="Sites"
      flush
      actions={
        <>
          <Input
            className="w-36"
            placeholder="Filter"
            aria-label="Filter sites"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Segments
            label="Show"
            value={show}
            onChange={setShow}
            options={[
              ["all", "All"],
              ["blocked", "Blocked"],
            ]}
          />
        </>
      }
    >
      <Load query={query}>
        {(d) => {
          const rows = d.sites
            .filter(
              (s) =>
                s.name.includes(search.toLowerCase()) &&
                (show === "all" || s.blocked > 0)
            )
            .map((s) => ({
              name: s.name,
              count: show === "all" ? s.count : s.blocked,
              detail:
                show === "all" && s.blocked
                  ? `${count(s.blocked)} blocked`
                  : ago(s.last),
            }))
            .sort((a, b) => b.count - a.count)
          return (
            <div className="h-[560px] overflow-y-auto">
              {rows.length ? (
                <Ranking
                  rows={rows}
                  action={(r) => (
                    <RowMenu label={r.name} items={menu(r.name)} />
                  )}
                />
              ) : (
                <Blank>{search ? "No matches" : "Nothing yet"}</Blank>
              )}
            </div>
          )
        }}
      </Load>
    </Panel>
  )
}

function PiholeDevice() {
  const { ip } = Route.useParams()
  const [days, setDays] = useState(1)
  const devices = useQuery(queries.devices).data?.devices ?? []
  const sampling = useContext(Sampling)
  const device = sampling ? devices[0] : devices.find((d) => d.ip === ip)
  const today = useQuery(queries.usage(1)).data?.devices.find(
    (d) => d.ip === ip
  )
  const query = useQuery(queries.deviceQueries(ip, days))
  const dns = useQuery(queries.deviceDns(ip))
  const d = query.data
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button
          variant="outline"
          size="icon"
          aria-label="All devices"
          nativeButton={false}
          render={<Link to="/pihole/devices" />}
        >
          <ArrowLeftIcon />
        </Button>
        <span className="flex-1 text-sm text-muted-foreground">
          All devices
        </span>
        <Segments
          label="Period"
          value={days}
          onChange={setDays}
          options={[
            [1, "24 hours"],
            [7, "7 days"],
            [30, "30 days"],
          ]}
        />
      </div>
      {device && (
        <DeviceAbout
          device={device}
          by="pihole"
          today={today && today.down + today.up}
          others={devices.filter(
            (d) => d.ip !== ip && !!d.name && d.name === device.name
          )}
        />
      )}
      <ChartPanel
        figures={[
          { label: "Queries", color: "var(--chart-1)", value: count(d?.total) },
          {
            label: "Blocked",
            color: "var(--chart-3)",
            value: count(d?.blocked),
          },
          { label: "Sites", value: count(d?.unique) },
        ]}
      >
        <div className="h-60">
          <Load query={query}>
            {(q) => <LookupChart history={q.points} days={days} />}
          </Load>
        </div>
      </ChartPanel>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <DeviceGroups ip={ip} paused={!!device?.dns_paused_until} />
          <Sites ip={ip} days={days} dns={dns.data} />
        </div>
        <Load query={dns}>
          {(value) => (
            <Filtering key={JSON.stringify(value)} ip={ip} dns={value} />
          )}
        </Load>
      </div>
    </>
  )
}

export const Route = createFileRoute("/pihole/devices_/$ip")({
  loader: ({ params: { ip } }) =>
    load([
      queries.devices,
      queries.usage(1),
      queries.deviceQueries(ip, 1),
      queries.deviceDns(ip),
      queries.deviceGroups,
    ])(),
  component: PiholeDevice,
})

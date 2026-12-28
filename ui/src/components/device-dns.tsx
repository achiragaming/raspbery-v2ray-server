import { useState } from "react"
import { LookupChart, Ranking } from "@/components/charts"
import { AreaField, Labelled, text } from "@/components/form"
import { Blank, ChartPanel, Load, Panel } from "@/components/panel"
import { Rolling } from "@/components/rolling"
import { RowMenu } from "@/components/row-menu"
import { Segments } from "@/components/segments"
import { Button } from "@/components/ui/button"
import { CheckChip } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { queries, useAction, type DeviceDns, type DnsMode } from "@/lib/api"
import { ago, count } from "@/lib/format"
import { useQuery } from "@/lib/query"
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

/** What Pi-hole keeps off this device. */
export function DeviceBlocking({ ip }: { ip: string }) {
  const query = useQuery(queries.deviceDns(ip))
  return (
    <Load query={query}>
      {(dns) => <Blocking key={JSON.stringify(dns)} ip={ip} dns={dns} />}
    </Load>
  )
}

function Blocking({ ip, dns }: { ip: string; dns: DeviceDns }) {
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
        actions={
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
        }
        footer={
          <Button type="submit" disabled={run.isPending}>
            Save
          </Button>
        }
      >
        {mode === "off" && (
          <p className="text-sm text-muted-foreground">
            This device opens everything.
          </p>
        )}
        <div className={cn("grid gap-5", mode === "off" && "hidden")}>
          <AreaField
            label="Allowed domains"
            name="allowed"
            rows={3}
            defaultValue={dns.allowed.join("\n")}
            placeholder="example.com"
          />
          <div className={cn("grid gap-5", mode !== "normal" && "hidden")}>
            <AreaField
              label="Blocked domains"
              name="blocked"
              rows={3}
              defaultValue={dns.blocked.join("\n")}
              placeholder="tiktok.com"
            />
            {dns.lists.length > 0 && (
              <Labelled label="Extra lists">
                <div className="flex flex-wrap gap-2">
                  {dns.lists.map((l) => (
                    <CheckChip
                      key={l.id}
                      name="lists"
                      value={String(l.id)}
                      defaultChecked={l.on}
                    >
                      <span className="min-w-0 truncate" title={l.address}>
                        {l.comment || l.address}
                      </span>
                    </CheckChip>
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

/** What this device asked for, and what it didn't get. */
export function DeviceLookups({ ip, days }: { ip: string; days: number }) {
  const query = useQuery(queries.deviceQueries(ip, days))
  const d = query.data
  return (
    <ChartPanel
      figures={[
        {
          label: "Queries",
          color: "var(--chart-1)",
          value: <Rolling value={d?.total ?? 0} format={count} />,
        },
        {
          label: "Blocked",
          color: "var(--chart-3)",
          value: <Rolling value={d?.blocked ?? 0} format={count} />,
        },
        {
          label: "Sites",
          value: <Rolling value={d?.unique ?? 0} format={count} />,
        },
      ]}
    >
      <div className="h-60">
        <Load query={query}>
          {(q) => <LookupChart history={q.points} days={days} />}
        </Load>
      </div>
    </ChartPanel>
  )
}

export function DeviceNames({ ip, days }: { ip: string; days: number }) {
  const dns = useQuery(queries.deviceDns(ip)).data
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
            type="search"
            className="w-44"
            placeholder="Find"
            aria-label="Find a site"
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
            <div className="h-[520px] overflow-y-auto">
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

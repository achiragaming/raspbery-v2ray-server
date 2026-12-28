import { createFileRoute } from "@tanstack/react-router"
import { CornerArt } from "@/components/art"
import { DOWN, Key, MiniArea, UP } from "@/components/charts"
import { ConfigSwitch } from "@/components/config-switch"
import { LiveChart, type Sample } from "@/components/live-chart"
import { Door, Dot, Page, Tile } from "@/components/panel"
import { allLists, useProtected } from "@/components/protection-lists"
import { Rolling } from "@/components/rolling"
import { Ring } from "@/components/shapes"
import { queries } from "@/lib/api"
import { bytes, count, many, mbps, recent, targetName } from "@/lib/format"
import { load } from "@/lib/load"
import { SECTIONS } from "@/lib/nav"
import { useQuery } from "@/lib/query"

const NONE: Sample[] = []
const one = (n: number) => n.toFixed(1)
const icons = new Map(
  SECTIONS.flatMap((s) => s.pages.map((p) => [p.to, p.icon] as const))
)

function Clash() {
  const o = useQuery(queries.overview).data
  const live = useQuery(queries.traffic).data ?? NONE
  const usage = useQuery(queries.usage(1)).data
  const routing = useQuery(queries.routing).data
  const configs = useQuery(queries.configs).data
  const lines = useQuery(queries.lines).data?.lines
  const safe = useProtected()
  const killed = useQuery(queries.devices).data?.protect.vpn_only
  const [down, up] = recent(live)
  const node = o?.nodes.find((n) => n.name === o.active)
  const alive = o?.nodes.filter((n) => n.alive !== false).length ?? 0
  const services = routing?.rules.filter(
    (r) => r.kind === "GEOSITE" && !r.from && r.enabled
  ).length
  const doors: [to: string, title: string, detail?: string][] = [
    ["/clash/diagram", "Diagram", "From your devices to the internet"],
    [
      "/clash/groups",
      "Groups",
      routing && many(routing.groups.length, "group"),
    ],
    [
      "/clash/rules",
      "Rules",
      routing &&
        `${routing.rules.filter((r) => r.enabled).length} of ${routing.rules.length} on`,
    ],
    [
      "/clash/dns",
      "DNS",
      routing &&
        (routing.dns === "DIRECT" && !killed
          ? "Goes direct"
          : `Goes through ${targetName(routing.dns === "DIRECT" ? "VPN" : routing.dns)}`),
    ],
    [
      "/clash/services",
      "Services",
      services ? `${services} with their own route` : "All take the default",
    ],
    [
      "/clash/rule-sets",
      "Rule sets",
      routing &&
        (routing.rule_sets.length
          ? many(routing.rule_sets.length, "set")
          : "None"),
    ],
    [
      "/clash/lines",
      "Internet lines",
      lines && `${lines.filter((l) => !l.error).length} of ${lines.length} up`,
    ],
    ["/clash/configs", "Configs", configs && `${configs.length} saved`],
    ["/clash/internal", "Internal network", "What this machine itself uses"],
    [
      "/clash/logs",
      "Logs",
      o && `${count(o.problems.hour)} warnings this hour`,
    ],
    [
      "/clash/settings",
      "Settings",
      o?.clash.version ? `Version ${o.clash.version}` : "Health check",
    ],
  ]
  return (
    <Page
      title="Clash"
      actions={
        <>
          <span className="text-sm text-muted-foreground">Config</span>
          <ConfigSwitch className="min-w-40" />
        </>
      }
    >
      <div className="grid gap-3 lg:grid-cols-4">
        <Tile
          to="/clash/traffic"
          title="Traffic"
          className="min-h-92 lg:col-span-2"
          value={
            <>
              <Rolling value={mbps(down)} format={one} />{" "}
              <span className="font-sans text-sm font-normal tracking-normal text-muted-foreground">
                Mbps
              </span>
            </>
          }
          detail={
            usage && `${bytes(usage.total[0] + usage.total[1])} used today`
          }
        >
          <div className="mb-2 flex gap-4 text-[13px] text-muted-foreground">
            {[DOWN, UP].map((s, i) => (
              <span key={s.key} className="flex items-center gap-2">
                <Key color={s.color} />
                {s.name}
                <span className="text-foreground tabular-nums">
                  {one(mbps([down, up][i]))}
                </span>
              </span>
            ))}
          </div>
          <div className="-mx-6 -mb-6">
            <LiveChart data={live} bare className="h-44" />
          </div>
        </Tile>
        <Tile
          to="/clash/nodes"
          title="Nodes"
          className="lg:col-span-2"
          value={
            o ? (o.clash.up ? (o.active ?? "None") : "Clash is down") : "–"
          }
          detail={
            o &&
            [
              node?.history.at(-1) && `${node.history.at(-1)} ms`,
              `${alive} of ${o.nodes.length} up`,
            ]
              .filter(Boolean)
              .join(" · ")
          }
          art={
            <CornerArt
              name="world"
              className="max-sm:hidden lg:right-3 lg:bottom-4 lg:size-44 xl:right-6 xl:size-72"
            />
          }
        >
          <ul className="grid max-w-60 gap-2 text-[13px]">
            {o?.nodes.slice(0, 4).map((n) => (
              <li key={n.name} className="flex h-6 items-center gap-2.5">
                <Dot ok={n.alive} live={n.name === o.active} />
                <span className="min-w-0 flex-1 truncate">{n.name}</span>
                <MiniArea
                  values={n.history}
                  label={`Ping of ${n.name}`}
                  className="h-5 w-16"
                />
                <span className="w-14 text-right text-muted-foreground tabular-nums">
                  {n.history.at(-1)
                    ? `${n.history.at(-1)} ms`
                    : n.alive === false
                      ? "Down"
                      : "–"}
                </span>
              </li>
            ))}
          </ul>
        </Tile>
        <Tile
          to="/clash/connections"
          title="Connections"
          className="lg:col-span-2"
          value={<Rolling value={o?.connections ?? 0} format={count} />}
          detail="Open right now"
          art={<CornerArt name="routes" />}
        />
        <Tile
          to="/clash/protection"
          title="Protection"
          className="lg:col-span-2"
          value={
            <>
              {safe.on} of {safe.all} on
            </>
          }
          detail="Leaks, malware and tracking"
          art={<CornerArt name="shield" />}
        >
          <Ring part={safe.on / Math.max(1, safe.all)} size={64}>
            {Math.round((safe.on / Math.max(1, safe.all)) * 100)}%
          </Ring>
        </Tile>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {doors.map(([to, title, detail]) => (
          <Door
            key={to}
            to={to}
            icon={icons.get(to)!}
            title={title}
            detail={detail ?? ""}
          />
        ))}
      </div>
    </Page>
  )
}

export const Route = createFileRoute("/clash/")({
  loader: load([
    queries.overview,
    queries.traffic,
    queries.usage(1),
    queries.routing,
    queries.configs,
    queries.lines,
    queries.devices,
    allLists,
  ]),
  component: Clash,
})

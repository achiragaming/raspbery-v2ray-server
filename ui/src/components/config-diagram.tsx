import { Link } from "@tanstack/react-router"
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import { ExpandIcon, LockIcon } from "@/components/icons"
import { Dot } from "@/components/panel"
import { Button } from "@/components/ui/button"
import {
  queries,
  type Config,
  type Lines,
  type Proxies,
  type System,
} from "@/lib/api"
import { useQuery } from "@/lib/query"
import { mbps, recent, targetName } from "@/lib/format"
import { GROUP_KINDS, ruleName } from "@/lib/rules"
import { cn } from "@/lib/utils"

const WIDTH = 196
const GAP = 36
const SPACE = 14
const HEAD = 36
const BOX = 52
const LINE = 20
const SHOWN = 16
const SMALLEST = 0.62
/** Around what runs on this machine: space inside the frame, and its name below. */
const PAD = 12
const NAME = 30
/** The same on the left while the way from Pi-hole to Clash has to go around the tunnel. */
const AROUND = 26
/** How long after a column the next one appears, in milliseconds. */
const STEP = 90
const ALL_USED = ["chain", "load-balance"]

type Box = { id: string; column: number; height: number; x: number; y: number }
type Edge = { from: string; to: string; live: boolean }
type Source = { id: string; target: string; lines: string[]; locked?: string }

/** What the machine itself sends to the internet, through Pi-hole's or Clash's own connection. */
const OWN: Record<string, string[]> = {
  pihole: ["Block list updates"],
  clash: ["DNS lookups", "Rule set updates", "VPN checks"],
}
/** A free lane through a column, for the lines that skip it. */
const VIA = "via:"
const LANE = 8
const ownHeight = (id: string) => BOX + OWN[id].length * LINE + 10

const lineId = (name: string) => `line:${name}`

/** The same config as it runs with the kill switch on: nothing you chose goes around the VPN. */
function tight(config: Config): Config {
  const closed = <T extends { target: string }>(item: T): T =>
    item.target === "DIRECT" ? { ...item, target: "VPN" } : item
  return {
    ...config,
    rules: config.rules.map(closed),
    devices: config.devices.map(closed),
    default: config.default === "DIRECT" ? "VPN" : config.default,
    groups: config.groups.map((g) => {
      if (g.kind === "chain") return g
      const members = g.members.filter((m) => m !== "DIRECT")
      return { ...g, members: members.length ? members : ["REJECT"] }
    }),
  }
}

/** The rules in the order Clash reads them, joined where they lead to the same place. */
function sourcesOf(config: Config, system: System) {
  const list: Source[] = []
  const add = (kind: string, target: string, line: string, locked?: string) => {
    const id = `${kind}:${target}`
    const found = list.find((s) => s.id === id)
    if (found) found.lines.push(line)
    else list.push({ id, target, lines: [line], locked })
  }
  const servers = system.rules.filter((r) => r.what === "VPN server").length
  for (const r of system.rules) {
    if (r.what === "Local network")
      add("system", r.target, `Local network, ${r.value}`, "System config")
    if (r.what === "Local name")
      add("system", r.target, r.value, "System config")
    if (r.what === "DNS server")
      add(
        "system",
        r.target,
        `DNS server, ${r.value.replace("/32", "")}`,
        "System config"
      )
  }
  if (servers)
    add(
      "system",
      "DIRECT",
      `${servers} VPN server${servers > 1 ? "s" : ""}`,
      "System config"
    )
  config.devices
    .filter((d) => d.target === "REJECT")
    .forEach((d) => add("rules", d.target, d.name))
  config.rules
    .filter((r) => r.enabled)
    .forEach((r) => add("rules", r.target, ruleName(r)))
  config.devices
    .filter((d) => d.target !== "REJECT")
    .forEach((d) => add("rules", d.target, d.name))
  add("rules", config.default, list.length ? "Everything else" : "Everything")
  return list
}

/** Lines that skip columns go through a lane in each one, so none runs behind a box. */
function addLanes(boxes: Box[], edges: Edge[]) {
  const columnOf = new Map(boxes.map((b) => [b.id, b.column]))
  const lanes = new Map<string, Box>()
  const out = new Map<string, Edge>()
  const add = (from: string, to: string, live: boolean) => {
    const id = `${from}>${to}`
    out.set(id, { from, to, live: live || !!out.get(id)?.live })
  }
  for (const e of edges) {
    let from = e.from
    const [start, end] = [columnOf.get(e.from), columnOf.get(e.to)]
    if (start !== undefined && end !== undefined)
      for (let column = start + 1; column < end; column++) {
        const id = `${VIA}${column}:${e.to}`
        lanes.set(id, { id, column, height: LANE, x: 0, y: 0 })
        add(from, id, e.live)
        from = id
      }
    add(from, e.to, e.live)
  }
  return { boxes: [...boxes, ...lanes.values()], edges: [...out.values()] }
}

function layout(
  config: Config,
  proxies: Proxies,
  system: System,
  lines: Lines,
  remote: boolean
) {
  const groups = new Map(config.groups.map((g) => [g.name, g]))
  const sources = sourcesOf(config, system)
  const columns = new Map<string, number>()
  const wanted: Edge[] = []
  const visit = (name: string, column: number) => {
    const seen = columns.get(name)
    if (seen !== undefined && seen >= column) return
    columns.set(name, column)
    const group = groups.get(name)
    group?.members.forEach((m) => {
      if (seen === undefined)
        wanted.push({
          from: name,
          to: m,
          live: ALL_USED.includes(group.kind) || proxies[name]?.now === m,
        })
      visit(m, column + 1)
    })
  }
  const inside = new Set(config.groups.flatMap((g) => g.members))
  sources.forEach((s) => visit(s.target, 2))
  config.groups
    .filter((g) => !inside.has(g.name))
    .forEach((g) => visit(g.name, 2))
  config.nodes.forEach((n) => visit(n, 2))
  const nodes = Math.max(3, ...columns.values())
  const internet = nodes + 1

  const left = remote ? AROUND : PAD
  const real: Box[] = [
    { id: "devices", column: 0, height: BOX, x: 0, y: 0 },
    { id: "pihole", column: 0, height: ownHeight("pihole"), x: 0, y: 0 },
    ...(remote ? [{ id: "remote", column: 0, height: BOX, x: 0, y: 0 }] : []),
    { id: "clash", column: 0, height: ownHeight("clash"), x: 0, y: 0 },
    ...sources.map((s) => ({
      id: s.id,
      column: 1,
      height:
        20 + LINE * (Math.min(s.lines.length, SHOWN + 1) + (s.locked ? 1 : 0)),
      x: 0,
      y: 0,
    })),
    ...[...columns].map(([id, column]) => ({
      id,
      column: groups.has(id) ? column : nodes,
      height: BOX,
      x: 0,
      y: 0,
    })),
    ...lines.lines.map((l) => ({
      id: lineId(l.name),
      column: internet,
      height: BOX,
      x: 0,
      y: 0,
    })),
  ]
  if (remote) wanted.push({ from: "remote", to: "pihole", live: true })
  wanted.push(
    { from: "devices", to: "pihole", live: true },
    { from: "pihole", to: "clash", live: true }
  )
  sources.forEach((s) =>
    wanted.push(
      { from: "devices", to: s.id, live: true },
      { from: s.id, to: s.target, live: true }
    )
  )
  columns.forEach((_, id) => {
    if (groups.has(id) || id === "REJECT") return
    lines.lines.forEach((l) =>
      wanted.push({
        from: id,
        to: lineId(l.name),
        live:
          l.used !== false && (id === "DIRECT" || proxies[id]?.alive !== false),
      })
    )
  })

  const { boxes, edges } = addLanes(real, wanted)
  const stacks = Array.from({ length: internet + 1 }, (_, c) =>
    boxes.filter((b) => b.column === c)
  )
  const tall = stacks.map((s, c) =>
    s.reduce(
      (sum, b) => sum + b.height + SPACE,
      c ? -SPACE : PAD + NAME - SPACE
    )
  )
  const height = Math.max(...tall)
  stacks.forEach((stack, c) => {
    // Next to whatever leads there, so that few lines cross.
    if (c > 1) {
      const middle = (b: Box) => {
        const from = edges
          .filter((e) => e.to === b.id)
          .flatMap((e) => boxes.filter((o) => o.id === e.from && o.column < c))
        return from.length
          ? from.reduce((sum, o) => sum + o.y + o.height / 2, 0) / from.length
          : height
      }
      const order = new Map(stack.map((b) => [b.id, middle(b)]))
      stack.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
    }
    let y = HEAD + (height - tall[c]) / 2
    for (const box of stack) {
      box.x = left + (c && PAD) + c * (WIDTH + GAP)
      box.y = y
      y += box.height + SPACE + (box.id === "devices" ? PAD : 0)
    }
  })
  return {
    boxes,
    edges,
    sources: new Map(sources.map((s) => [s.id, s])),
    groups,
    nodes,
    internet,
    height: height + HEAD,
    left,
    width: left + PAD + internet * (WIDTH + GAP) + WIDTH,
  }
}

function curve(from: Box, to: Box) {
  const around = to.y - from.y - from.height > BOX
  if (from.column === to.column && around) {
    const [y1, y2] = [from.y + from.height / 2, to.y + to.height / 2]
    const x = from.x - AROUND / 2
    return `M${from.x},${y1} Q${x},${y1} ${x},${y1 + 14} L${x},${y2 - 14} Q${x},${y2} ${to.x},${y2}`
  }
  if (from.column === to.column) {
    const x = from.x + WIDTH / 2
    return from.y < to.y
      ? `M${x},${from.y + from.height} L${x},${to.y}`
      : `M${x},${from.y} L${x},${to.y + to.height}`
  }
  const [x1, y1, x2, y2] = [
    from.x + WIDTH,
    from.y + from.height / 2,
    to.x,
    to.y + to.height / 2,
  ]
  const bend = Math.max(28, (x2 - x1) / 2)
  const through = to.id.startsWith(VIA) ? WIDTH : 0
  return `M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2} L${x2 + through},${y2}`
}

const wait = (ms: number) => ({ "--wait": `${ms}ms` }) as CSSProperties

const NO_LINES: Lines = {
  mode: "balance",
  first: "Main",
  lines: [
    {
      name: "Main",
      router: "",
      delay: null,
      error: null,
      share: 1,
      used: null,
    },
  ],
}

/** Everything Clash does with a connection, from the device to the internet. */
export function ConfigDiagram({
  config: saved,
  proxies = {},
}: {
  config: Config
  proxies?: Proxies
}) {
  const system = useQuery(queries.system).data
  const lines = useQuery(queries.lines).data ?? NO_LINES
  const live = useQuery({ ...queries.live, enabled: saved.active }).data
  const killed =
    useQuery(queries.devices).data?.protect.vpn_only && saved.active
  const config = killed ? tight(saved) : saved
  const tunnel = useQuery(queries.tunnel).data
  const outer = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  useLayoutEffect(() => {
    setRoom(outer.current!.clientWidth)
    const size = new ResizeObserver(([e]) => setRoom(e.contentRect.width))
    size.observe(outer.current!)
    return () => size.disconnect()
  }, [])
  if (!system) return <div ref={outer} className="h-96" />

  const {
    boxes,
    edges,
    sources,
    groups,
    nodes,
    internet,
    height,
    left,
    width,
  } = layout(config, proxies, system, lines, !!tunnel?.on)
  const scale = room ? Math.min(1, Math.max(SMALLEST, room / width)) : 1
  const find = new Map(boxes.map((b) => [b.id, b]))
  const [first, last] = [find.get("pihole")!, find.get("clash")!]
  const flow = edges
    .filter((e) => e.live && find.has(e.from) && find.has(e.to))
    .map((e) => curve(find.get(e.from)!, find.get(e.to)!))
    .join(" ")
  const sorted = [...edges].sort((a, b) => Number(a.live) - Number(b.live))
  const rate = (samples?: [number, number, number][]) => {
    const [down, up] = recent(samples)
    return mbps(down + up)
  }
  const speed = (n: number) => (n >= 0.05 ? `${n.toFixed(1)} Mbps` : "")

  const frame = (
    b: Box,
    to: string,
    className: string,
    children: ReactNode
  ) => {
    const style = {
      left: b.x,
      top: b.y,
      width: WIDTH,
      height: b.height,
      ...wait(b.column * STEP),
    }
    const box = cn(
      "diagram-box absolute flex rounded-xl border bg-background px-3.5 text-sm",
      className
    )
    return config.active ? (
      <Link
        key={b.id}
        to={to}
        style={style}
        className={cn(
          box,
          "outline-none hover:border-ring focus-visible:border-ring"
        )}
      >
        {children}
      </Link>
    ) : (
      <div key={b.id} style={style} className={box}>
        {children}
      </div>
    )
  }
  const plain = (
    b: Box,
    to: string,
    name: string,
    detail: string,
    options: { ok?: boolean | null; locked?: boolean } = {}
  ) =>
    frame(
      b,
      to,
      cn(
        "flex-col justify-center",
        options.locked && "border-dashed border-foreground/25 bg-transparent"
      ),
      <>
        <span className="flex min-w-0 items-center gap-2 leading-5">
          {options.ok !== undefined && <Dot ok={options.ok} />}
          <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
          {options.locked && (
            <LockIcon className="size-3.5 shrink-0 text-muted-foreground" />
          )}
        </span>
        <span className="truncate text-xs leading-4 text-muted-foreground tabular-nums">
          {detail}
        </span>
        {OWN[b.id] && (
          <span className="mt-1.5 grid border-t border-dashed pt-1 text-[13px]">
            {OWN[b.id].map((what) => (
              <span key={what} className="truncate leading-5">
                {what}
              </span>
            ))}
          </span>
        )}
      </>
    )

  const draw = (b: Box) => {
    if (b.id === "devices")
      return plain(b, "/clash/devices", "Devices", system.subnet, {
        locked: true,
      })
    if (b.id === "remote")
      return plain(
        b,
        "/settings/remote",
        "Cloudflare tunnel",
        tunnel?.address?.replace("https://", "") ?? "Connecting",
        { ok: tunnel?.connected || null, locked: true }
      )
    if (b.id === "pihole")
      return plain(b, "/pihole", "Pi-hole", `DNS, ${system.pihole_ip}`, {
        locked: true,
      })
    if (b.id === "clash")
      return plain(
        b,
        "/clash/settings",
        "Clash",
        `Gateway, ${system.clash_ip}`,
        { locked: true }
      )
    const source = sources.get(b.id)
    if (source) {
      const shown =
        source.lines.length > SHOWN + 1
          ? source.lines.slice(0, SHOWN)
          : source.lines
      return frame(
        b,
        source.locked ? "/common/system" : "/clash/rules",
        cn(
          "flex-col justify-center",
          source.locked && "border-dashed border-foreground/25 bg-transparent"
        ),
        <>
          {source.locked && (
            <span className="flex items-center justify-between text-xs leading-5 text-muted-foreground">
              {source.locked}
              <LockIcon className="size-3.5" />
            </span>
          )}
          {shown.map((line, i) => (
            <span key={i} className="truncate leading-5" title={line}>
              {line}
            </span>
          ))}
          {source.lines.length > shown.length && (
            <span className="leading-5 text-muted-foreground">
              {source.lines.length - shown.length} more
            </span>
          )}
        </>
      )
    }
    const line = lines.lines.find((l) => lineId(l.name) === b.id)
    if (line)
      return plain(
        b,
        "/clash/lines",
        line.name === "Main" && lines.lines.length === 1
          ? "Internet"
          : line.name,
        speed(rate(live?.lines[line.name])) || line.router,
        { ok: line.error ? false : line.delay ? true : null, locked: true }
      )
    const group = groups.get(b.id)
    if (group)
      return plain(
        b,
        "/clash/groups",
        group.name,
        `${GROUP_KINDS[group.kind]}, ${group.members.length} in it`,
        config.active ? { ok: proxies[b.id]?.alive ?? null } : {}
      )
    if (b.id === "DIRECT")
      return plain(
        b,
        "/clash/rules",
        "Direct",
        speed(rate(live?.nodes.DIRECT)) || "Without VPN"
      )
    if (b.id === "REJECT")
      return plain(b, "/clash/rules", "Block", "Goes nowhere")
    const p = proxies[b.id]
    return plain(
      b,
      "/clash/nodes",
      targetName(b.id),
      [p?.delay && `${p.delay} ms`, speed(rate(live?.nodes[b.id]))]
        .filter(Boolean)
        .join(", ") || "Node",
      config.active ? { ok: p?.alive ?? null } : {}
    )
  }
  const headings = [
    "Network",
    "Rules",
    ...Array.from({ length: nodes - 2 }, (_, i) => (i ? "" : "Groups")),
    "Nodes",
    "Internet",
  ]

  return (
    <div className="diagram group/diagram relative bg-card">
      <Button
        variant="outline"
        size="icon-sm"
        className="absolute top-2 right-4 z-10 opacity-0 transition-opacity group-hover/diagram:opacity-100 focus-visible:opacity-100"
        aria-label="Full screen"
        title="Full screen"
        onClick={() =>
          document.fullscreenElement
            ? document.exitFullscreen()
            : outer.current!.parentElement!.requestFullscreen()
        }
      >
        <ExpandIcon />
      </Button>
      {killed && (
        <p className="border-t px-6 py-3 text-[13px] text-muted-foreground">
          <Link
            to="/clash/protection"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Kill switch is on.
          </Link>{" "}
          What you set to Direct uses the VPN, and is blocked while the VPN is
          down.
        </p>
      )}
      <div ref={outer} className="mx-6 overflow-x-auto pt-2 pb-6">
        <div
          className="mx-auto"
          style={{ width: width * scale, height: height * scale }}
        >
          <div
            className="relative origin-top-left"
            style={{ width, height, transform: `scale(${scale})` }}
          >
            {headings.map((h, i) => (
              <span
                key={i}
                className="absolute top-0 text-[13px] text-muted-foreground"
                style={{ left: left + (i && PAD) + i * (WIDTH + GAP) + 2 }}
              >
                {h}
              </span>
            ))}
            <Link
              to="/clash/internal"
              className="absolute flex items-end rounded-2xl border bg-muted/40 px-3.5 pb-2 text-xs text-muted-foreground outline-none hover:border-ring hover:text-foreground focus-visible:border-ring"
              style={{
                left: 0,
                top: first.y - PAD,
                width: left + WIDTH + PAD,
                height: last.y + last.height + NAME - first.y + PAD,
              }}
            >
              Internal network
            </Link>
            <svg
              width={width}
              height={height}
              className="pointer-events-none absolute inset-0"
              aria-hidden
            >
              {sorted.map((e) => {
                const [from, to] = [find.get(e.from), find.get(e.to)]
                if (!from || !to) return null
                const d = curve(from, to)
                return (
                  <path
                    key={`${e.from}>${e.to}`}
                    d={d}
                    pathLength={1}
                    fill="none"
                    strokeWidth={1.5}
                    className={cn(
                      "diagram-line",
                      e.live ? "stroke-foreground/25" : "stroke-border"
                    )}
                    style={
                      {
                        d: `path("${d}")`,
                        ...wait(from.column * STEP + 160),
                      } as CSSProperties
                    }
                  />
                )
              })}
              {config.active && (
                <g className="diagram-flow" style={wait(internet * STEP + 500)}>
                  <path
                    d={flow}
                    fill="none"
                    strokeWidth={1.5}
                    className="flow stroke-foreground/80"
                  />
                </g>
              )}
            </svg>
            {boxes.map((b) => (b.id.startsWith(VIA) ? null : draw(b)))}
          </div>
        </div>
      </div>
    </div>
  )
}

import { useMutation, useQuery } from "@tanstack/react-query"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { AreaField, text, TextField } from "@/components/form"
import { HomeFields, inRange, rangeOf } from "@/components/home-fields"
import { EthernetIcon, PlusIcon, XIcon } from "@/components/icons"
import { LineDialog } from "@/components/line-dialog"
import { Dot } from "@/components/panel"
import { Logo } from "@/components/shell"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import {
  api,
  client,
  queries,
  type ExtraLine,
  type Installation,
} from "@/lib/api"
import { cn } from "@/lib/utils"

const NAMES: Record<string, string> = { clash: "Clash", pihole: "Pi-hole" }
const reload = () => client.invalidateQueries({ queryKey: ["install"] })

function Progress({
  container: c,
  starting,
}: {
  container: Installation["containers"][number]
  starting: boolean
}) {
  const { task } = c
  const done = starting ? c.state === "running" : c.downloaded
  const failed = !done && task?.failed
  return (
    <li className="px-5 pt-4">
      <div className="flex items-center gap-3">
        <Dot ok={done ? true : failed ? false : null} />
        <span className="flex-1 font-medium">{NAMES[c.name]}</span>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {done
            ? starting
              ? "Running"
              : "Downloaded"
            : failed
              ? "Trying again"
              : [task?.text ?? "Waiting", task?.percent && `${task.percent}%`]
                  .filter(Boolean)
                  .join(" ")}
        </span>
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full origin-left rounded-full bg-primary transition-transform duration-700 ease-out"
          style={{
            transform: `scaleX(${done ? 1 : (task?.percent ?? 0) / 100})`,
          }}
        />
      </div>
      <p
        className={cn(
          "line-clamp-2 h-11 pt-2 text-[13px] text-destructive",
          !failed && "invisible"
        )}
      >
        {task?.text}
      </p>
    </li>
  )
}

function Screen({
  title,
  step,
  children,
}: {
  title: string
  step: number
  children: ReactNode
}) {
  return (
    <main className="grid min-h-dvh place-content-center px-4 py-10">
      <div className="grid w-[min(440px,calc(100vw-2rem))] gap-6">
        <Logo />
        <div className="grid gap-3">
          <div className="flex gap-1.5" aria-label={`Step ${step} of 5`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <span
                key={n}
                className={cn(
                  "h-1 flex-1 rounded-full transition-colors duration-500",
                  n <= step ? "bg-primary" : "bg-muted"
                )}
              />
            ))}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        </div>
        {children}
      </div>
    </main>
  )
}

function Containers({
  data,
  starting,
}: {
  data: Installation
  starting: boolean
}) {
  return (
    <ul className="divide-y rounded-2xl border bg-card text-sm">
      {data.containers.map((c) => (
        <Progress key={c.name} container={c} starting={starting} />
      ))}
    </ul>
  )
}

const TITLES = ["Internet", "Home network", "VPN"]

function Lines({
  data: { addresses: a },
  lines,
  setLines,
}: {
  data: Installation
  lines: ExtraLine[]
  setLines: (lines: ExtraLine[]) => void
}) {
  const [adding, setAdding] = useState(false)
  const rows = [{ name: "Main", card: a.card, router: a.router }, ...lines]
  return (
    <>
      <ul className="divide-y rounded-2xl border bg-card text-sm">
        {rows.map((l, i) => (
          <li key={l.name} className="flex min-h-16 items-center gap-3 px-5">
            <EthernetIcon className="size-5" />
            <span className="grid flex-1">
              <span className="font-medium">{l.name}</span>
              <span className="text-[13px] text-muted-foreground tabular-nums">
                {l.card}, router {l.router}
              </span>
            </span>
            {i > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove ${l.name}`}
                onClick={() => setLines(lines.filter((o) => o !== l))}
              >
                <XIcon />
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" onClick={() => setAdding(true)}>
        <PlusIcon />
        Add another internet line
      </Button>
      {adding && (
        <LineDialog
          lines={lines}
          main={{ router: a.router }}
          save={(next) => {
            if (lines.some((l) => l.name === next.name) || next.name === "Main")
              toast.error("Every line needs its own name")
            else {
              setLines([...lines, next])
              setAdding(false)
            }
            return null
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  )
}

function Choose({ data }: { data: Installation }) {
  const { addresses: a } = data
  const [at, setAt] = useState(0)
  const [lines, setLines] = useState<ExtraLine[]>([])
  const [places, setPlaces] = useState(a.now)
  const [dhcp, setDhcp] = useState(() =>
    data.dhcp.map((ip) => inRange(ip, rangeOf(places.clash)))
  )
  const network = {
    lines,
    home: places.home,
    web: places.web,
    gateway: places.clash,
    dns: places.pihole,
    dhcp,
  }
  const next = useMutation({
    mutationFn: async (f: FormData) => {
      if (at === 1) await api("/install/check", "POST", network)
      if (at === 2)
        await api("/install", "POST", {
          ...network,
          servers: text(f, "servers")
            .split(/[\s,]+/)
            .filter(Boolean),
          link: text(f, "link"),
        })
    },
    onSuccess: () => (at < 2 ? setAt(at + 1) : reload()),
  })
  const back = () => {
    next.reset()
    setAt(at - 1)
  }
  return (
    <Screen title={TITLES[at]} step={at + 2}>
      <form
        className="grid gap-6"
        onSubmit={(event) => {
          event.preventDefault()
          // The dialog for a line has a form of its own.
          if (event.target === event.currentTarget)
            next.mutate(new FormData(event.currentTarget))
        }}
      >
        {at === 0 && <Lines data={data} lines={lines} setLines={setLines} />}
        {at === 1 && (
          <>
            <HomeFields
              addresses={a}
              taken={lines.map((l) => l.card)}
              places={places}
              onChange={(now) => {
                if (rangeOf(now.clash) !== rangeOf(places.clash))
                  setDhcp(dhcp.map((ip) => inRange(ip, rangeOf(now.clash))))
                setPlaces(now)
              }}
            />
            <div className="grid grid-cols-2 gap-4">
              {["DHCP from", "DHCP to"].map((label, i) => (
                <TextField
                  key={label}
                  label={label}
                  name={`dhcp-${i}`}
                  required
                  value={dhcp[i]}
                  onChange={(e) => setDhcp(dhcp.with(i, e.target.value.trim()))}
                />
              ))}
            </div>
          </>
        )}
        {at === 2 && (
          <>
            <AreaField
              label="VPN link"
              name="link"
              placeholder="vless://, trojan://, ss://, hysteria2://"
              hint="Optional. You can add nodes later."
            />
            <AreaField
              label="DNS servers"
              name="servers"
              required
              defaultValue={data.servers.join("\n")}
              hint="Where Clash looks up names, one per line."
            />
          </>
        )}
        {next.error && <FieldError>{next.error.message}</FieldError>}
        <div className="flex gap-3">
          {at > 0 && (
            <Button type="button" size="lg" variant="outline" onClick={back}>
              Back
            </Button>
          )}
          <Button
            type="submit"
            size="lg"
            className="flex-1"
            disabled={next.isPending}
          >
            {next.isPending && at === 1
              ? "Checking"
              : at === 2
                ? "Start"
                : "Next"}
          </Button>
        </div>
      </form>
    </Screen>
  )
}

/** The first run: download, internet lines, home network, VPN, start. */
export function Install() {
  const { data } = useQuery(queries.install)
  const download = useMutation({
    mutationFn: () => api("/install/download", "POST"),
    onSuccess: reload,
  })
  if (!data) return null
  const { now, router, card } = data.addresses
  const starting = data.step === "started" || data.step === "ready"
  if (starting)
    return (
      <Screen
        title={
          data.step === "ready" ? "Clash and Pi-hole are running" : "Starting"
        }
        step={5}
      >
        <Containers data={data} starting />
        <p className="text-sm text-muted-foreground">
          {now.home
            ? `Now connect your devices to ${now.home.card}, with a switch or a Wi-Fi access point. The dashboard stays at http://${now.web}.`
            : `Now turn off DHCP on your router, ${router}. Devices use this gateway after they reconnect.`}
        </p>
        <Button
          size="lg"
          disabled={data.step !== "ready"}
          onClick={() => client.invalidateQueries({ queryKey: ["me"] })}
        >
          Open the dashboard
        </Button>
      </Screen>
    )
  if (data.containers.every((c) => c.downloaded)) return <Choose data={data} />
  const loading = data.step === "download" || download.isPending
  return (
    <Screen title="Download Clash and Pi-hole" step={1}>
      <Containers data={data} starting={false} />
      <Button size="lg" disabled={loading} onClick={() => download.mutate()}>
        {loading ? `Downloading over ${card}` : "Download"}
      </Button>
    </Screen>
  )
}

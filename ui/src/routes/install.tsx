import { useMutation, useQuery } from "@tanstack/react-query"
import { useRef, useState, type ReactNode } from "react"
import { AreaField, text, TextField } from "@/components/form"
import { Dot } from "@/components/panel"
import { Logo } from "@/components/shell"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { api, client, queries, type Installation } from "@/lib/api"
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
          <div className="flex gap-1.5" aria-label={`Step ${step} of 4`}>
            {[1, 2, 3, 4].map((n) => (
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

function Choose({ data }: { data: Installation }) {
  const form = useRef<HTMLFormElement>(null)
  const [pihole, setPihole] = useState(false)
  const start = useMutation({
    mutationFn: (f: FormData) =>
      api("/install", "POST", {
        gateway: text(f, "gateway"),
        servers: text(f, "servers")
          .split(/[\s,]+/)
          .filter(Boolean),
        link: text(f, "link"),
        dns: text(f, "dns"),
        dhcp: [text(f, "start"), text(f, "end")],
      }),
    onSuccess: reload,
  })
  return (
    <Screen
      title={pihole ? "Set up Pi-hole" : "Set up Clash"}
      step={pihole ? 3 : 2}
    >
      <form
        ref={form}
        className="grid gap-6"
        onSubmit={(event) => {
          event.preventDefault()
          if (pihole) start.mutate(new FormData(event.currentTarget))
          else setPihole(true)
        }}
      >
        <div className={cn("grid gap-6", pihole && "hidden")}>
          <TextField
            label="Gateway address"
            name="gateway"
            required
            defaultValue={data.gateway}
            hint={`A free address in ${data.subnet}. Devices send their traffic here, and Clash passes it on to your router, ${data.router}.`}
          />
          <AreaField
            label="DNS servers"
            name="servers"
            required
            defaultValue={data.servers.join("\n")}
            hint="Where Clash looks up names, one per line."
          />
          <AreaField
            label="VPN link"
            name="link"
            placeholder="vless://, trojan://, ss://, hysteria2://"
            hint="Optional. You can add nodes later."
          />
        </div>
        <div className={cn("grid gap-6", !pihole && "hidden")}>
          <TextField
            label="DNS address"
            name="dns"
            required
            defaultValue={data.dns}
            hint={`A free address in ${data.subnet}. Devices ask here for every name.`}
          />
          <div className="grid grid-cols-2 gap-4">
            <TextField
              label="DHCP from"
              name="start"
              required
              defaultValue={data.dhcp[0]}
            />
            <TextField
              label="DHCP to"
              name="end"
              required
              defaultValue={data.dhcp[1]}
            />
          </div>
          <p className="text-[13px] text-muted-foreground">
            Pi-hole gives these addresses to your devices.
          </p>
        </div>
        {start.error && <FieldError>{start.error.message}</FieldError>}
        <div className="flex gap-3">
          {pihole && (
            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={() => setPihole(false)}
            >
              Back
            </Button>
          )}
          <Button
            type="submit"
            size="lg"
            className="flex-1"
            disabled={start.isPending}
          >
            {pihole ? "Start" : "Next"}
          </Button>
        </div>
      </form>
    </Screen>
  )
}

/** The first run: download, Clash, Pi-hole, start. */
export function Install() {
  const { data } = useQuery(queries.install)
  const download = useMutation({
    mutationFn: () => api("/install/download", "POST"),
    onSuccess: reload,
  })
  if (!data) return null
  const starting = data.step === "started" || data.step === "ready"
  if (starting)
    return (
      <Screen
        title={
          data.step === "ready" ? "Clash and Pi-hole are running" : "Starting"
        }
        step={4}
      >
        <Containers data={data} starting />
        <p className="text-sm text-muted-foreground">
          Now turn off DHCP on your router, {data.router}. Devices use this
          gateway after they reconnect.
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
        {loading ? `Downloading over ${data.card}` : "Download"}
      </Button>
    </Screen>
  )
}

import { useMutation, useQuery } from "@tanstack/react-query"
import { AreaField, text } from "@/components/form"
import { Dot } from "@/components/panel"
import { Logo } from "@/components/shell"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { api, client, queries, type Container } from "@/lib/api"
import { cn } from "@/lib/utils"

const NAMES: Record<string, string> = { clash: "Clash", pihole: "Pi-hole" }
const list = "divide-y rounded-2xl border bg-card text-sm"
const line = "flex h-12 items-center justify-between gap-4 px-5"

function Progress({ container: c }: { container: Container }) {
  const running = c.state === "running"
  const { task } = c
  return (
    <li className="px-5 py-4">
      <div className="flex items-center gap-3">
        <Dot ok={running ? true : task?.failed ? false : null} />
        <span className="flex-1 font-medium">{NAMES[c.name]}</span>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {running
            ? "Running"
            : task?.failed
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
            transform: `scaleX(${running ? 1 : (task?.percent ?? 0) / 100})`,
          }}
        />
      </div>
      <p
        className={cn(
          "h-10 pt-2 text-[13px] text-destructive",
          (running || !task?.failed) && "invisible"
        )}
      >
        <span className="line-clamp-2">{task?.text}</span>
      </p>
    </li>
  )
}

/** Between creating the login and the first look at the dashboard. */
export function Install() {
  const { data } = useQuery(queries.install)
  const start = useMutation({
    mutationFn: (form: FormData) =>
      api("/install", "POST", { link: text(form, "link") }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["install"] }),
  })
  if (!data) return null
  const { network: n } = data
  return (
    <main className="grid min-h-dvh place-content-center px-4 py-10">
      <div className="grid w-[min(440px,calc(100vw-2rem))] gap-6">
        <div className="grid gap-4">
          <Logo />
          <h1 className="text-2xl font-semibold tracking-tight">
            {data.ready
              ? "Clash and Pi-hole are running"
              : data.started
                ? "Setting up"
                : "Set up your gateway"}
          </h1>
        </div>
        {data.started ? (
          <>
            <ul className={list}>
              {data.containers.map((c) => (
                <Progress key={c.name} container={c} />
              ))}
            </ul>
            <p className="text-sm text-muted-foreground">
              Once both are running, turn off DHCP on your router ({n.router}).
              Pi-hole takes over, and devices use this gateway when they
              reconnect.
            </p>
            <Button
              size="lg"
              disabled={!data.ready}
              onClick={() => client.invalidateQueries({ queryKey: ["me"] })}
            >
              Open the dashboard
            </Button>
          </>
        ) : (
          <form
            className="grid gap-6"
            onSubmit={(event) => {
              event.preventDefault()
              start.mutate(new FormData(event.currentTarget))
            }}
          >
            <dl className={list}>
              {[
                ["Network", n.subnet],
                ["Router", n.router],
                ["Pi-hole", n.pihole],
                ["Clash", n.clash],
                ["Downloads over", n.card],
              ].map(([name, value]) => (
                <div key={name} className={line}>
                  <dt className="text-muted-foreground">{name}</dt>
                  <dd className="tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <AreaField
              label="VPN link"
              name="link"
              placeholder="vless://, trojan://, ss://, hysteria2://"
              hint="Optional. You can add nodes later."
            />
            {start.error && <FieldError>{start.error.message}</FieldError>}
            <Button type="submit" size="lg" disabled={start.isPending}>
              Download Clash and Pi-hole
            </Button>
          </form>
        )}
      </div>
    </main>
  )
}

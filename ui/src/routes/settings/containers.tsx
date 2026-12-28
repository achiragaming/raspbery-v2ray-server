import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useConfirm } from "@/components/confirm"
import {
  DownloadIcon,
  LogsIcon,
  PlayIcon,
  PowerIcon,
  RestartIcon,
  ServerIcon,
} from "@/components/icons"
import {
  Dot,
  Item,
  Load,
  Page,
  Panel,
  Round,
  surface,
} from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Facts } from "@/components/ui/sheet"
import { queries, useAction } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { ago } from "@/lib/format"
import { usePower } from "@/lib/power"
import { cn } from "@/lib/utils"

const NAMES: Record<string, string> = { clash: "Clash", pihole: "Pi-hole" }
const STATES: Record<string, string> = {
  exited: "Stopped",
  created: "Not started",
  missing: "Not installed",
}
const STOPPED: Record<string, string> = {
  clash: "All devices lose internet access while Clash is down.",
  pihole: "DNS stops working on all devices while Pi-hole is down.",
}

function Containers() {
  const query = useQuery(queries.overview)
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const power = usePower()
  const act = async (
    name: string,
    action: "start" | "stop" | "restart",
    label: string
  ) => {
    if (
      action === "start" ||
      (await confirm({
        title: `${label} ${NAMES[name]}?`,
        body: STOPPED[name],
        action: label,
      }))
    )
      mutate({
        path: `/containers/${name}/${action}`,
        done: `${NAMES[name]}: ${label.toLowerCase()} done`,
      })
  }
  return (
    <Page title="Containers">
      <Load query={query}>
        {(o) => (
          <div className="grid gap-5 lg:grid-cols-2">
            {o.containers.map((c) => {
              const running = c.state === "running"
              const busy = isPending || c.task?.busy
              return (
                <Panel
                  key={c.name}
                  title={NAMES[c.name]}
                  detail={
                    <span className="flex items-center gap-2">
                      <Dot
                        ok={running && c.health !== "unhealthy"}
                        live={running}
                      />
                      {running
                        ? c.health === "unhealthy"
                          ? "Not well"
                          : "Running"
                        : (STATES[c.state] ?? c.state)}
                    </span>
                  }
                  actions={
                    <Button
                      variant="ghost"
                      nativeButton={false}
                      render={
                        <Link
                          to={
                            c.name === "clash" ? "/clash/logs" : "/pihole/logs"
                          }
                        />
                      }
                    >
                      <LogsIcon />
                      Logs
                    </Button>
                  }
                  footer={
                    running ? (
                      <>
                        <Button
                          variant="ghost"
                          disabled={busy}
                          onClick={() => act(c.name, "stop", "Stop")}
                        >
                          Stop
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => act(c.name, "restart", "Restart")}
                        >
                          Restart
                        </Button>
                        <Button
                          disabled={busy}
                          onClick={() =>
                            mutate({ path: `/containers/${c.name}/update` })
                          }
                        >
                          <DownloadIcon />
                          Update
                        </Button>
                      </>
                    ) : (
                      <Button
                        disabled={busy || c.state === "missing"}
                        onClick={() => act(c.name, "start", "Start")}
                      >
                        <PlayIcon />
                        Start
                      </Button>
                    )
                  }
                >
                  <Facts
                    rows={[
                      ["Version", c.version ?? "–"],
                      [
                        "Started",
                        running && c.started
                          ? ago(Date.parse(c.started) / 1000)
                          : "–",
                      ],
                    ]}
                  />
                  <div className="mt-5 h-10 text-[13px]">
                    <p
                      className={cn(
                        "truncate",
                        c.error || c.task?.failed
                          ? "text-destructive"
                          : "text-muted-foreground"
                      )}
                      title={c.error ?? c.task?.text}
                    >
                      {c.error ??
                        ([
                          c.task?.text,
                          c.task?.busy &&
                            c.task.percent !== null &&
                            `${c.task.percent}%`,
                        ]
                          .filter(Boolean)
                          .join(" ") ||
                          `Updates download over ${o.card}, not the VPN`)}
                    </p>
                    <div
                      className={cn(
                        "mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/[0.07] transition-opacity duration-500",
                        !c.task?.busy && "opacity-0"
                      )}
                    >
                      <div
                        className="h-full origin-left rounded-full bg-lime transition-transform duration-700 ease-fluid"
                        style={{
                          transform: `scaleX(${(c.task?.percent ?? 0) / 100})`,
                        }}
                      />
                    </div>
                  </div>
                </Panel>
              )
            })}
          </div>
        )}
      </Load>
      <ul className={surface}>
        <Item
          lead={<Round icon={ServerIcon} />}
          title="This machine"
          text="Clash, Pi-hole and this dashboard run on it"
        >
          <Button variant="secondary" onClick={() => power("reboot")}>
            <RestartIcon />
            <span className="max-sm:sr-only">Restart</span>
          </Button>
          <Button variant="destructive" onClick={() => power("poweroff")}>
            <PowerIcon />
            <span className="max-sm:sr-only">Shut down</span>
          </Button>
        </Item>
      </ul>
    </Page>
  )
}

export const Route = createFileRoute("/settings/containers")({
  loader: load([queries.overview]),
  component: Containers,
})

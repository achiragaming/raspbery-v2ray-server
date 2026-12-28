import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useConfirm } from "@/components/confirm"
import {
  DownloadIcon,
  PowerIcon,
  RestartIcon,
  ServerIcon,
  ShieldIcon,
  WorkflowIcon,
} from "@/components/icons"
import { Dot, Load, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { queries, useAction } from "@/lib/api"
import { ago } from "@/lib/format"
import { usePower } from "@/lib/power"

const NAMES: Record<string, string> = { clash: "Clash", pihole: "Pi-hole" }
const tile =
  "grid size-11 shrink-0 place-items-center rounded-xl border bg-background"
const STATES: Record<string, string> = {
  exited: "stopped",
  created: "not started",
  missing: "not installed",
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
    <>
      <Panel
        title="Containers"
        detail={
          query.data && `Updates download over ${query.data.card}, not the VPN`
        }
        flush
      >
        <Load query={query}>
          {(o) => (
            <ul className="divide-y border-t">
              {o.containers.map((c) => {
                const running = c.state === "running"
                return (
                  <li
                    key={c.name}
                    className="flex flex-wrap items-center gap-3 px-6 py-4 text-sm"
                  >
                    <span className={tile}>
                      {c.name === "clash" ? (
                        <WorkflowIcon className="size-5" />
                      ) : (
                        <ShieldIcon className="size-5" />
                      )}
                    </span>
                    <div className="grid min-w-40 flex-1">
                      <span className="flex items-center gap-2">
                        {NAMES[c.name]}
                        <Dot ok={running && c.health !== "unhealthy"} />
                      </span>
                      <span
                        className="truncate text-[13px] text-muted-foreground tabular-nums"
                        title={c.task?.text}
                      >
                        {c.task?.busy
                          ? null
                          : (c.error ??
                            [
                              c.version,
                              running && c.started
                                ? `started ${ago(Date.parse(c.started) / 1000)}`
                                : (STATES[c.state] ?? c.state),
                              c.task?.text,
                            ]
                              .filter(Boolean)
                              .join(" · "))}
                        {c.task?.busy &&
                          [
                            c.task.text,
                            c.task.percent !== null && `${c.task.percent}%`,
                          ]
                            .filter(Boolean)
                            .join(" ")}
                      </span>
                    </div>
                    {running && (
                      <Button
                        variant="outline"
                        disabled={isPending || c.task?.busy}
                        onClick={() =>
                          mutate({ path: `/containers/${c.name}/update` })
                        }
                      >
                        <DownloadIcon />
                        Update
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      nativeButton={false}
                      render={
                        <Link
                          to={
                            c.name === "clash" ? "/clash/logs" : "/pihole/logs"
                          }
                        />
                      }
                    >
                      Logs
                    </Button>
                    {running ? (
                      <>
                        <Button
                          variant="outline"
                          disabled={isPending || c.task?.busy}
                          onClick={() => act(c.name, "restart", "Restart")}
                        >
                          Restart
                        </Button>
                        <Button
                          variant="outline"
                          disabled={isPending || c.task?.busy}
                          onClick={() => act(c.name, "stop", "Stop")}
                        >
                          Stop
                        </Button>
                      </>
                    ) : (
                      <Button
                        disabled={
                          isPending || c.task?.busy || c.state === "missing"
                        }
                        onClick={() => act(c.name, "start", "Start")}
                      >
                        Start
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Load>
      </Panel>
      <Panel title="Machine" flush>
        <div className="flex flex-wrap items-center gap-4 border-t px-6 py-5 text-sm">
          <span className={tile}>
            <ServerIcon className="size-5" />
          </span>
          <span className="mr-auto min-w-40">
            The computer Clash and Pi-hole run on
          </span>
          <Button variant="outline" onClick={() => power("reboot")}>
            <RestartIcon />
            Restart
          </Button>
          <Button variant="destructive" onClick={() => power("poweroff")}>
            <PowerIcon />
            Shut down
          </Button>
        </div>
      </Panel>
    </>
  )
}

export const Route = createFileRoute("/settings/containers")({
  loader: load([queries.overview]),
  component: Containers,
})

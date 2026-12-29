import { createFileRoute, Link } from "@tanstack/react-router"
import {
  heldBy,
  isNew,
  isOnline,
  KINDS,
  nameOf,
} from "@/components/device-about"
import { ShieldIcon, WorkflowIcon } from "@/components/icons"
import { Blank, Dot, Load, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { queries } from "@/lib/api"
import { ago } from "@/lib/format"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

/** Who is there, and the way to both pages about each. */
function AllDevices() {
  const query = useQuery(queries.devices)
  return (
    <Panel title="Devices" flush>
      <Load query={query}>
        {({ devices, error }) =>
          devices.length ? (
            <ul className="divide-y border-t">
              {[...devices]
                .sort((a, b) => Number(isOnline(b)) - Number(isOnline(a)))
                .map((d) => {
                  const Icon = KINDS[d.about?.kind ?? "unknown"]
                  const held = heldBy(d)
                  const seen = d.about?.last ?? d.seen
                  return (
                    <li
                      key={d.ip}
                      className="flex min-h-18 flex-wrap items-center gap-x-4 gap-y-3 px-6 py-3 text-sm"
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-background">
                        <Icon className="size-5" />
                      </span>
                      <span className="grid min-w-44 flex-1 grid-cols-1 gap-0.5">
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="max-w-full truncate font-medium">
                            {nameOf(d)}
                          </span>
                          {isNew(d) && <Badge>New</Badge>}
                          {held.map((text) => (
                            <Badge key={text} variant="destructive">
                              {text}
                            </Badge>
                          ))}
                        </span>
                        <span className="flex items-center gap-2 truncate text-[13px] text-muted-foreground tabular-nums">
                          <Dot ok={isOnline(d) ? true : null} />
                          {[
                            isOnline(d)
                              ? "Online"
                              : seen && `Last here ${ago(seen)}`,
                            d.about?.what ?? d.vendor,
                            d.ip,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <Button
                        variant="outline"
                        nativeButton={false}
                        render={
                          <Link to="/clash/devices/$ip" params={{ ip: d.ip }} />
                        }
                      >
                        <WorkflowIcon />
                        Clash
                      </Button>
                      <Button
                        variant="outline"
                        nativeButton={false}
                        render={
                          <Link
                            to="/pihole/devices/$ip"
                            params={{ ip: d.ip }}
                          />
                        }
                      >
                        <ShieldIcon />
                        Pi-hole
                      </Button>
                    </li>
                  )
                })}
            </ul>
          ) : (
            <Blank>{error ?? "No devices seen yet"}</Blank>
          )
        }
      </Load>
    </Panel>
  )
}

export const Route = createFileRoute("/common/")({
  loader: load([queries.devices]),
  component: AllDevices,
})

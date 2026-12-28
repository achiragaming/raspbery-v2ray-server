import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { ChevronDownIcon, ChevronRightIcon, LockIcon } from "@/components/icons"
import { Fragment } from "react"
import { Dot, Load, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { queries, type System } from "@/lib/api"
import { targetName } from "@/lib/format"

function Path({ s }: { s: System }) {
  const o = useQuery(queries.overview).data
  const steps = [
    { name: "Devices", detail: s.subnet, ok: null, to: "/common" },
    {
      name: "Pi-hole",
      detail: s.pihole_ip,
      ok: o?.pihole.up ?? null,
      to: "/pihole",
    },
    {
      name: "Clash",
      detail: s.clash_ip,
      ok: o?.clash.up ?? null,
      to: "/clash",
    },
    { name: s.config, detail: "Active config", ok: null, to: "/clash/diagram" },
    {
      name: "Internet",
      detail: o?.active ?? targetName(s.default),
      ok: o ? !!o.active : null,
      to: "/clash/nodes",
    },
  ]
  return (
    <div className="flex flex-col items-stretch gap-2 px-6 pb-6 lg:flex-row lg:items-center">
      {steps.map((step, i) => (
        <Fragment key={step.detail + i}>
          {i > 0 && (
            <>
              <ChevronRightIcon
                className="size-4 shrink-0 text-muted-foreground max-lg:hidden"
                aria-hidden
              />
              <ChevronDownIcon
                className="size-4 self-center text-muted-foreground lg:hidden"
                aria-hidden
              />
            </>
          )}
          <Link
            to={step.to}
            className="grid min-w-0 flex-1 gap-1 rounded-xl border bg-background px-4 py-3 text-sm transition-colors outline-none hover:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <span className="flex min-w-0 items-center gap-2 font-medium">
              {step.ok !== null && <Dot ok={step.ok} />}
              <span className="truncate">{step.name}</span>
            </span>
            <span className="truncate text-[13px] text-muted-foreground tabular-nums">
              {step.detail}
            </span>
          </Link>
        </Fragment>
      ))}
    </div>
  )
}

const row =
  "flex min-h-12 items-center justify-between gap-6 px-6 py-2.5 text-sm"

function SystemPage() {
  return (
    <Load query={useQuery(queries.system)}>
      {(s) => (
        <>
          <Panel
            title="System config"
            detail={
              <span className="inline-flex items-center gap-1.5">
                <LockIcon className="size-3" aria-hidden />
                Applies to every config
              </span>
            }
            flush
          >
            <Path s={s} />
          </Panel>
          <Panel title="Connection" flush>
            <dl className="divide-y border-t">
              {[
                [
                  "Gateway and DNS given to devices",
                  s.dhcp ? `${s.clash_ip}, ${s.pihole_ip}` : "DHCP is off",
                ],
                ["Pi-hole asks", `Clash, ${s.clash_ip}`],
                ["Clash asks", s.dns.join(", ")],
                ["Router", s.router],
              ].map(([name, value]) => (
                <div key={name} className={row}>
                  <dt className="text-muted-foreground">{name}</dt>
                  <dd className="min-w-0 text-right break-words tabular-nums">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Panel
            title="Rules before every config"
            flush
            actions={
              <Button
                variant="outline"
                nativeButton={false}
                render={<Link to="/clash/rules" />}
              >
                Rules of {s.config}
              </Button>
            }
          >
            <ul className="divide-y border-t">
              {s.rules.map((r) => (
                <li
                  key={r.what + r.value}
                  className="flex h-14 items-center gap-4 px-6 text-sm"
                >
                  <LockIcon
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate">{r.value}</span>
                    <span className="text-[13px] text-muted-foreground">
                      {r.what}
                    </span>
                  </span>
                  <span>{targetName(r.target)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </Load>
  )
}

export const Route = createFileRoute("/common/system")({
  loader: load([queries.system, queries.overview]),
  component: SystemPage,
})

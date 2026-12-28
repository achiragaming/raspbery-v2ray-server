import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { ChevronDownIcon, ChevronRightIcon } from "@/components/icons"
import { Fragment } from "react"
import { Dot, Item, Load, Page, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Facts } from "@/components/ui/sheet"
import { queries, type System } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { targetName } from "@/lib/format"

function Path({ s }: { s: System }) {
  const o = useQuery(queries.overview).data
  const steps = [
    { name: "Devices", detail: s.subnet, ok: null, to: "/common/devices" },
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
    <div className="flex flex-col items-stretch gap-2 lg:flex-row lg:items-center">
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
            className="grid min-w-0 flex-1 gap-1 rounded-[1.75rem] border bg-card px-5 py-4 text-sm transition-colors duration-300 outline-none hover:border-foreground/20 focus-visible:border-ring"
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

function SystemPage() {
  return (
    <Page title="System config">
      <Load query={useQuery(queries.system)}>
        {(s) => (
          <>
            <Path s={s} />
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <Panel title="Connection">
                <Facts
                  rows={[
                    [
                      "Devices get",
                      s.dhcp ? `${s.clash_ip}, ${s.pihole_ip}` : "DHCP is off",
                    ],
                    ["Pi-hole asks", `Clash, ${s.clash_ip}`],
                    ["Clash asks", s.dns.join(", ")],
                    ["Router", s.router],
                  ]}
                />
              </Panel>
              <Panel
                title="Rules before every config"
                flush
                actions={
                  <Button
                    variant="secondary"
                    size="sm"
                    nativeButton={false}
                    render={<Link to="/clash/rules" />}
                  >
                    Rules of {s.config}
                  </Button>
                }
              >
                <ul className="divide-y pb-2">
                  {s.rules.map((r) => (
                    <Item key={r.what + r.value} title={r.value} text={r.what}>
                      {targetName(r.target)}
                    </Item>
                  ))}
                </ul>
              </Panel>
            </div>
          </>
        )}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/common/system")({
  loader: load([queries.system, queries.overview]),
  component: SystemPage,
})

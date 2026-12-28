import type { ReactNode } from "react"
import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { AreaField, text } from "@/components/form"
import {
  GlobeIcon,
  MonitorSmartphoneIcon,
  ShieldIcon,
  ZapIcon,
  type Icon,
} from "@/components/icons"
import { Load, Page, Panel, Round, surface } from "@/components/panel"
import { DnsRoute } from "@/components/route-select"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Settings } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

const hostOf = (server: string) =>
  server.replace(/^\w+:\/\//, "").replace(/[/:].*$/, "")

function Stop({
  icon,
  title,
  on,
  children,
}: {
  icon: Icon
  title: string
  on?: boolean
  children: ReactNode
}) {
  return (
    <div className="grid w-44 shrink-0 justify-items-center gap-1 text-center">
      <Round icon={icon} on={on} />
      <span className="pt-2 text-sm font-medium" data-known>
        {title}
      </span>
      <div className="flex min-h-10 items-center text-[13px] text-muted-foreground">
        {children}
      </div>
    </div>
  )
}

/** The lookups on their way, down on a phone and to the right elsewhere. */
function Wire() {
  const line = { strokeWidth: 2, className: "flow stroke-chart-1" }
  return (
    <>
      <svg aria-hidden className="mt-5.5 h-0.5 min-w-0 flex-1 max-md:hidden">
        <line x1="4" y1="1" x2="100%" y2="1" {...line} />
      </svg>
      <svg aria-hidden className="my-2 h-10 w-0.5 md:hidden">
        <line x1="1" y1="2" x2="1" y2="100%" {...line} />
      </svg>
    </>
  )
}

/** The way of a lookup, with the part you can choose in the middle. */
function Way() {
  const route = useQuery(queries.routing).data?.dns
  const servers = useQuery(queries.settings).data?.clash.dns ?? []
  const killed = useQuery(queries.devices).data?.protect.vpn_only
  const direct = route === "DIRECT"
  return (
    <section className={cn(surface, "gap-8 p-6 md:p-10")}>
      <div className="flex items-start max-md:flex-col max-md:items-center">
        <Stop icon={MonitorSmartphoneIcon} title="Your devices">
          Ask where a site is
        </Stop>
        <Wire />
        <Stop
          icon={direct && !killed ? ZapIcon : ShieldIcon}
          title="Lookups go"
          on
        >
          <DnsRoute className="w-40" />
        </Stop>
        <Wire />
        <Stop icon={GlobeIcon} title="DNS servers">
          <span className="max-w-44 truncate">
            {servers.map(hostOf).join(", ")}
          </span>
        </Stop>
      </div>
      <p className="min-h-10 text-center text-sm text-balance text-muted-foreground">
        {killed && direct ? (
          <>
            The{" "}
            <Link
              to="/clash/protection"
              className="text-foreground underline underline-offset-4"
            >
              kill switch
            </Link>{" "}
            is on, so lookups use the VPN until you turn it off.
          </>
        ) : direct ? (
          "Lookups keep working when the VPN is down."
        ) : (
          "If this route goes down, no site opens, not even the direct ones."
        )}
      </p>
    </section>
  )
}

function Servers({ settings }: { settings: Settings }) {
  const run = useAction()
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const dns = text(data, "dns").split(/\s+/).filter(Boolean)
        run.mutate({
          path: "/settings",
          method: "PUT",
          body: {
            clash: { ...settings.clash, dns },
            pihole: settings.pihole,
          },
          done: "DNS servers saved",
        })
      }}
    >
      <Panel
        title="Servers"
        footer={
          <Button type="submit" disabled={run.isPending}>
            Save
          </Button>
        }
      >
        <AreaField
          label="One per line"
          name="dns"
          rows={3}
          required
          defaultValue={settings.clash.dns.join("\n")}
        />
      </Panel>
    </form>
  )
}

function DnsPage() {
  return (
    <Page title="DNS">
      <Way />
      <Load query={useQuery(queries.settings)}>
        {(s) => <Servers key={s.clash.dns.join()} settings={s} />}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/clash/dns")({
  loader: load([queries.settings, queries.routing, queries.devices]),
  component: DnsPage,
})

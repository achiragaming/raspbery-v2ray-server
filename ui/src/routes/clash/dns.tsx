import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { AreaField, text } from "@/components/form"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Load, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Routing, type Settings } from "@/lib/api"
import { targetName } from "@/lib/format"
import { useQuery } from "@/lib/query"

function Way({ routing: r }: { routing: Routing }) {
  const { mutate, isPending } = useAction()
  const killed = useQuery(queries.devices).data?.protect.vpn_only
  const direct = r.dns === "DIRECT"
  return (
    <Panel title="Route">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <p className="min-h-10 max-w-xl content-center text-sm text-muted-foreground">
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
        <OptionSelect
          label="DNS route"
          className="w-44"
          value={r.dns}
          disabled={isPending}
          options={targetOptions(r.targets.filter((t) => t !== "REJECT"))}
          onChange={(target) =>
            mutate({
              path: "/dns-route",
              body: { target },
              done: `DNS route is ${targetName(target)}`,
            })
          }
        />
      </div>
    </Panel>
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
        <div className="max-w-md">
          <AreaField
            label="One per line"
            name="dns"
            rows={3}
            required
            defaultValue={settings.clash.dns.join("\n")}
          />
        </div>
      </Panel>
    </form>
  )
}

function DnsPage() {
  return (
    <>
      <h2 className="flex min-h-9 items-center text-lg font-semibold tracking-tight">
        DNS
      </h2>
      <Load query={useQuery(queries.routing)}>
        {(r) => <Way routing={r} />}
      </Load>
      <Load query={useQuery(queries.settings)}>
        {(s) => <Servers key={s.clash.dns.join()} settings={s} />}
      </Load>
    </>
  )
}

export const Route = createFileRoute("/clash/dns")({
  loader: load([queries.settings, queries.routing, queries.devices]),
  component: DnsPage,
})

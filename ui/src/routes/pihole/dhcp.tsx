import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { text, TextField } from "@/components/form"
import { Blank, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type Settings } from "@/lib/api"

type Lease = { ip: string; name: string; hwaddr: string; expires: number }

function Form({ settings }: { settings: Settings }) {
  const run = useAction()
  const p = settings.pihole
  const [active, setActive] = useState(p.dhcp_active)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const pihole = {
          dhcp_active: active,
          dhcp_start: text(data, "start"),
          dhcp_end: text(data, "end"),
          dhcp_lease: text(data, "lease"),
          dhcp_domain: text(data, "domain"),
        }
        run.mutate({
          path: "/settings",
          method: "PUT",
          body: { clash: settings.clash, pihole },
          done: "DHCP settings saved",
        })
      }}
    >
      <Panel
        title="DHCP server"
        detail={settings.subnet}
        actions={
          <Switch
            aria-label="DHCP server"
            checked={active}
            onCheckedChange={setActive}
          />
        }
        footer={
          <Button type="submit" disabled={run.isPending}>
            Save
          </Button>
        }
      >
        <div className="grid max-w-md gap-5">
          <div className="grid grid-cols-2 gap-4">
            <TextField
              label="Range start"
              name="start"
              required
              defaultValue={p.dhcp_start}
            />
            <TextField
              label="Range end"
              name="end"
              required
              defaultValue={p.dhcp_end}
            />
            <TextField
              label="Lease time"
              name="lease"
              required
              defaultValue={p.dhcp_lease}
              placeholder="24h"
            />
            <TextField
              label="Domain"
              name="domain"
              required
              defaultValue={p.dhcp_domain}
            />
          </div>
        </div>
      </Panel>
    </form>
  )
}

function Leases() {
  const query = useQuery(
    queries.pihole<{ leases: Lease[] }>("dhcp/leases", 10_000)
  )
  const { mutate } = useAction()
  const confirm = useConfirm()
  return (
    <Panel title="Leases" flush>
      <Load query={query}>
        {(d) =>
          d.leases.length === 0 ? (
            <Blank>No leases</Blank>
          ) : (
            <ul className="divide-y">
              {d.leases.map((l) => (
                <li
                  key={l.ip}
                  className="flex h-14 items-center gap-4 pr-4 pl-6 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {l.name === "*" ? "Unnamed" : l.name}
                  </span>
                  <span className="tabular-nums">{l.ip}</span>
                  <span className="hidden w-36 text-muted-foreground tabular-nums sm:block">
                    {l.hwaddr}
                  </span>
                  <span className="hidden w-32 text-right text-muted-foreground tabular-nums md:block">
                    {l.expires
                      ? new Date(l.expires * 1000).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "Never expires"}
                  </span>
                  <RowMenu
                    label={l.ip}
                    items={[
                      {
                        label: "Release",
                        danger: true,
                        run: async () => {
                          if (
                            await confirm({
                              title: `Release ${l.ip}?`,
                              action: "Release",
                            })
                          )
                            mutate({
                              path: `/pihole/dhcp/leases/${l.ip}`,
                              method: "DELETE",
                              done: "Lease released",
                            })
                        },
                      },
                    ]}
                  />
                </li>
              ))}
            </ul>
          )
        }
      </Load>
    </Panel>
  )
}

function Dhcp() {
  const query = useQuery(queries.settings)
  return (
    <>
      <Load query={query}>
        {(s) => <Form key={JSON.stringify(s.pihole)} settings={s} />}
      </Load>
      <Leases />
    </>
  )
}

export const Route = createFileRoute("/pihole/dhcp")({
  loader: load([queries.settings, queries.pihole("dhcp/leases")]),
  component: Dhcp,
})

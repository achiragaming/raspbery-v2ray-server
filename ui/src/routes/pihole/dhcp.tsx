import { createFileRoute, Link } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useConfirm } from "@/components/confirm"
import { SettingsIcon } from "@/components/icons"
import { Blank, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { queries, useAction } from "@/lib/api"
import { useQuery } from "@/lib/query"

type Lease = { ip: string; name: string; hwaddr: string; expires: number }

function Leases() {
  const query = useQuery(
    queries.pihole<{ leases: Lease[] }>("dhcp/leases", 10_000)
  )
  const { mutate } = useAction()
  const confirm = useConfirm()
  return (
    <Panel
      title="Leases"
      flush
      actions={
        <Button
          variant="outline"
          size="sm"
          nativeButton={false}
          render={<Link to="/common/home" />}
        >
          <SettingsIcon />
          DHCP server
        </Button>
      }
    >
      <Load query={query}>
        {(d) =>
          d.leases.length === 0 ? (
            <Blank>No leases</Blank>
          ) : (
            <ul className="@container divide-y">
              {d.leases.map((l) => (
                <li
                  key={l.ip}
                  className="flex min-h-14 items-center gap-4 pr-4 pl-6 text-sm"
                >
                  <span className="grid min-w-0 flex-1 grid-cols-1">
                    <span className="truncate">
                      {l.name === "*" ? "Unnamed" : l.name}
                    </span>
                    <span className="truncate text-[13px] text-muted-foreground tabular-nums @2xl:hidden">
                      {l.hwaddr}
                    </span>
                  </span>
                  <span className="tabular-nums">{l.ip}</span>
                  <span className="hidden w-36 text-muted-foreground tabular-nums @2xl:block">
                    {l.hwaddr}
                  </span>
                  <span className="hidden w-32 text-right text-muted-foreground tabular-nums @lg:block">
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

export const Route = createFileRoute("/pihole/dhcp")({
  loader: load([queries.pihole("dhcp/leases")]),
  component: Leases,
})

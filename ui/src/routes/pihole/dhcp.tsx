import { createFileRoute, Link } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useConfirm } from "@/components/confirm"
import { SettingsIcon } from "@/components/icons"
import { Blank, Item, Load, Page, Panel } from "@/components/panel"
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
    <Page
      title="DHCP"
      actions={
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link to="/common/home" />}
        >
          <SettingsIcon />
          DHCP server
        </Button>
      }
    >
      <Panel flush>
        <Load query={query}>
          {(d) =>
            d.leases.length === 0 ? (
              <Blank>No leases</Blank>
            ) : (
              <ul className="divide-y">
                {d.leases.map((l) => (
                  <Item
                    key={l.ip}
                    title={l.name === "*" ? "Unnamed" : l.name}
                    text={`${l.ip} · ${l.hwaddr}`}
                  >
                    <span className="text-[13px] text-muted-foreground tabular-nums max-sm:hidden">
                      {l.expires
                        ? `Until ${new Date(l.expires * 1000).toLocaleString(
                            [],
                            {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            }
                          )}`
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
                  </Item>
                ))}
              </ul>
            )
          }
        </Load>
      </Panel>
    </Page>
  )
}

export const Route = createFileRoute("/pihole/dhcp")({
  loader: load([queries.pihole("dhcp/leases")]),
  component: Leases,
})

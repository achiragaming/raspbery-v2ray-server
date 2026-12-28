import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import {
  dnsGroups,
  GroupPicker,
  pickedGroups,
  useGroupNames,
} from "@/components/group-picker"
import { Blank, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type DnsClient, type DnsGroup } from "@/lib/api"

const groupUrl = (g: DnsGroup) => `/pihole/groups/${encodeURIComponent(g.name)}`
const clientUrl = (c: DnsClient) =>
  `/pihole/clients/${encodeURIComponent(c.client)}`

function GroupDialog({
  group,
  onClose,
}: {
  group: DnsGroup | null
  onClose: () => void
}) {
  return (
    <FormDialog
      title={group ? "Edit group" : "Add group"}
      action={group ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => ({
        path: group ? groupUrl(group) : "/pihole/groups",
        method: group ? "PUT" : "POST",
        body: {
          name: text(data, "name"),
          comment: text(data, "comment") || null,
          enabled: group?.enabled ?? true,
        },
        done: "Group saved",
      })}
    >
      <TextField
        label="Name"
        name="name"
        required
        autoFocus
        defaultValue={group?.name}
      />
      <TextField
        label="Comment"
        name="comment"
        defaultValue={group?.comment ?? ""}
      />
    </FormDialog>
  )
}

function ClientDialog({
  client,
  onClose,
}: {
  client: DnsClient | null
  onClose: () => void
}) {
  const seen = useQuery(
    queries.pihole<{
      clients: { hwaddr: string; addresses: string; names: string }[]
    }>("clients/_suggestions")
  )
  return (
    <FormDialog
      title={client ? `Edit ${client.name || client.client}` : "Add client"}
      action={client ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const values = {
          comment: text(data, "comment") || null,
          groups: pickedGroups(data),
        }
        return client
          ? {
              path: clientUrl(client),
              method: "PUT",
              body: values,
              done: "Client saved",
            }
          : {
              path: "/pihole/clients",
              body: { client: text(data, "client"), ...values },
              done: "Client added",
            }
      }}
    >
      {!client && (
        <>
          <TextField
            label="Client"
            name="client"
            required
            autoFocus
            list="seen-clients"
            placeholder="IP, CIDR, MAC or hostname"
          />
          <datalist id="seen-clients">
            {seen.data?.clients.map((c) => (
              <option
                key={c.hwaddr}
                value={
                  c.hwaddr.startsWith("00:00:00:00")
                    ? c.addresses.split(",")[0]
                    : c.hwaddr
                }
              >
                {[c.names, c.addresses].filter(Boolean).join(" · ")}
              </option>
            ))}
          </datalist>
        </>
      )}
      <TextField
        label="Comment"
        name="comment"
        defaultValue={client?.comment ?? ""}
      />
      <Labelled label="Groups">
        <GroupPicker selected={client?.groups ?? [0]} />
      </Labelled>
    </FormDialog>
  )
}

function DnsClients() {
  const groups = useQuery(dnsGroups)
  const clients = useQuery(queries.pihole<{ clients: DnsClient[] }>("clients"))
  const [group, setGroup] = useState<DnsGroup | "new" | null>(null)
  const [client, setClient] = useState<DnsClient | "new" | null>(null)
  const names = useGroupNames()
  const { mutate } = useAction()
  const confirm = useConfirm()
  const remove = async (name: string, path: string) => {
    if (await confirm({ title: `Delete ${name}?`, action: "Delete" }))
      mutate({ path, method: "DELETE", done: `${name} deleted` })
  }
  return (
    <>
      <Panel
        title="Clients"
        flush
        actions={<Button onClick={() => setClient("new")}>Add client</Button>}
      >
        <Load query={clients}>
          {(d) =>
            d.clients.length === 0 ? (
              <Blank>No clients</Blank>
            ) : (
              <ul className="divide-y">
                {d.clients.map((c) => (
                  <li
                    key={c.id}
                    className="flex h-16 items-center gap-4 pr-4 pl-6 text-sm"
                  >
                    <div className="grid min-w-0 flex-1">
                      <span className="truncate">{c.name || c.client}</span>
                      <span className="truncate text-[13px] text-muted-foreground">
                        {[c.name && c.client, c.comment]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                    <span className="max-w-60 truncate text-muted-foreground">
                      {names(c.groups)}
                    </span>
                    <RowMenu
                      label={c.client}
                      items={[
                        { label: "Edit", run: () => setClient(c) },
                        {
                          label: "Delete",
                          run: () => remove(c.name || c.client, clientUrl(c)),
                          danger: true,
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
      <Panel
        title="Groups"
        flush
        actions={<Button onClick={() => setGroup("new")}>Add group</Button>}
      >
        <Load query={groups}>
          {(d) => (
            <ul className="divide-y">
              {d.groups.map((g) => (
                <li
                  key={g.id}
                  className="flex h-16 items-center gap-4 pr-4 pl-6 text-sm"
                >
                  <div className="grid min-w-0 flex-1">
                    <span className="truncate">{g.name}</span>
                    {g.comment && (
                      <span className="truncate text-[13px] text-muted-foreground">
                        {g.comment}
                      </span>
                    )}
                  </div>
                  <Switch
                    aria-label={`Use ${g.name}`}
                    checked={g.enabled}
                    onCheckedChange={(enabled) =>
                      mutate({
                        path: groupUrl(g),
                        method: "PUT",
                        body: { name: g.name, comment: g.comment, enabled },
                      })
                    }
                  />
                  <RowMenu
                    label={g.name}
                    items={[
                      { label: "Edit", run: () => setGroup(g) },
                      g.id !== 0 && {
                        label: "Delete",
                        run: () => remove(g.name, groupUrl(g)),
                        danger: true,
                      },
                    ]}
                  />
                </li>
              ))}
            </ul>
          )}
        </Load>
      </Panel>
      {group && (
        <GroupDialog
          group={group === "new" ? null : group}
          onClose={() => setGroup(null)}
        />
      )}
      {client && (
        <ClientDialog
          client={client === "new" ? null : client}
          onClose={() => setClient(null)}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/pihole/clients")({
  loader: load([queries.pihole("clients"), queries.pihole("groups")]),
  component: DnsClients,
})

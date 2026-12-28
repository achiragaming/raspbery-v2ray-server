import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useConfirm } from "@/components/confirm"
import { FormDialog, text, TextField } from "@/components/form"
import { PlusIcon } from "@/components/icons"
import { Blank, Item, Load, Page, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { queries, useAction } from "@/lib/api"
import { useQuery } from "@/lib/query"

type Records = { config: { dns: { hosts: string[]; cnameRecords: string[] } } }
const path = (kind: "hosts" | "cnameRecords", entry: string) =>
  `/pihole/config/dns/${kind}/${encodeURIComponent(entry)}`

function List({
  rows,
  empty,
  onDelete,
}: {
  rows: { key: string; from: string; to: string }[]
  empty: string
  onDelete: (key: string) => void
}) {
  if (!rows.length) return <Blank>{empty}</Blank>
  return (
    <ul className="divide-y">
      {rows.map((r) => (
        <Item key={r.key} title={r.from} text={r.to}>
          <RowMenu
            label={r.from}
            items={[
              { label: "Delete", run: () => onDelete(r.key), danger: true },
            ]}
          />
        </Item>
      ))}
    </ul>
  )
}

function DnsRecords() {
  const query = useQuery(queries.pihole<Records>("config/dns"))
  const { mutate } = useAction()
  const confirm = useConfirm()
  const remove = (kind: "hosts" | "cnameRecords") => async (entry: string) => {
    if (
      await confirm({
        title: "Delete this record?",
        body: entry,
        action: "Delete",
      })
    )
      mutate({
        path: path(kind, entry),
        method: "DELETE",
        done: "Record deleted",
      })
  }
  return (
    <Page title="Local records">
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel
          title="Names"
          flush
          actions={
            <FormDialog
              title="Add a name"
              action="Add"
              trigger={(open) => (
                <Button variant="secondary" onClick={open}>
                  <PlusIcon />
                  Add
                </Button>
              )}
              submit={(data) => ({
                path: path(
                  "hosts",
                  `${text(data, "ip")} ${text(data, "name").toLowerCase()}`
                ),
                method: "PUT",
                done: "Record added",
              })}
            >
              <TextField
                label="Name"
                name="name"
                required
                autoFocus
                placeholder="nas.lan"
                pattern="[A-Za-z0-9._\-]+"
              />
              <TextField
                label="Address"
                name="ip"
                required
                placeholder="192.168.8.10"
              />
            </FormDialog>
          }
        >
          <Load query={query}>
            {(d) => (
              <List
                empty="No records"
                onDelete={remove("hosts")}
                rows={d.config.dns.hosts.map((h) => {
                  const [ip, ...names] = h.split(/\s+/)
                  return { key: h, from: names.join(", "), to: ip }
                })}
              />
            )}
          </Load>
        </Panel>
        <Panel
          title="Aliases"
          flush
          actions={
            <FormDialog
              title="Add an alias"
              action="Add"
              trigger={(open) => (
                <Button variant="secondary" onClick={open}>
                  <PlusIcon />
                  Add
                </Button>
              )}
              submit={(data) => ({
                path: path(
                  "cnameRecords",
                  `${text(data, "alias")},${text(data, "to")}`.toLowerCase()
                ),
                method: "PUT",
                done: "Record added",
              })}
            >
              <TextField
                label="Name"
                name="alias"
                required
                autoFocus
                placeholder="files.lan"
                pattern="[A-Za-z0-9._\-]+"
              />
              <TextField
                label="Goes to"
                name="to"
                required
                placeholder="nas.lan"
                pattern="[A-Za-z0-9._\-]+"
              />
            </FormDialog>
          }
        >
          <Load query={query}>
            {(d) => (
              <List
                empty="No records"
                onDelete={remove("cnameRecords")}
                rows={d.config.dns.cnameRecords.map((c) => {
                  const parts = c.split(",")
                  return {
                    key: c,
                    from: parts.slice(0, -1).join(", ") || c,
                    to: parts.at(-1)!,
                  }
                })}
              />
            )}
          </Load>
        </Panel>
      </div>
    </Page>
  )
}

export const Route = createFileRoute("/pihole/records")({
  loader: load([queries.pihole("config/dns")]),
  component: DnsRecords,
})

import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMemo, useState } from "react"
import { useConfirm } from "@/components/confirm"
import { DataTable, type Column } from "@/components/data-table"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import {
  GroupPicker,
  pickedGroups,
  useGroupNames,
} from "@/components/group-picker"
import { OptionSelect } from "@/components/option-select"
import { Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type DomainRule } from "@/lib/api"
import { useQuery } from "@/lib/query"

const TYPES = [
  { value: "deny", label: "Block" },
  { value: "allow", label: "Allow" },
]
const KINDS = [
  { value: "exact", label: "Exact" },
  { value: "regex", label: "Regex" },
]
const url = (d: DomainRule) =>
  `/pihole/domains/${d.type}/${d.kind}/${encodeURIComponent(d.domain)}`
const body = ({ type, kind, comment, groups, enabled }: DomainRule) => ({
  type,
  kind,
  comment,
  groups,
  enabled,
})
const id = (d: DomainRule) => String(d.id)
const WIDTHS = [0, 90, 90, 160, 72, 76]
const DROP = ["kind", "type", "groups", "enabled"]

function DomainDialog({
  rule,
  onClose,
}: {
  rule: DomainRule | null
  onClose: () => void
}) {
  const [type, setType] = useState<string>(rule?.type ?? "deny")
  const [kind, setKind] = useState<string>(rule?.kind ?? "exact")
  return (
    <FormDialog
      title={rule ? "Edit domain" : "Add domain"}
      action={rule ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const values = {
          type,
          kind,
          comment: text(data, "comment") || null,
          groups: pickedGroups(data),
          enabled: rule?.enabled ?? true,
        }
        return rule
          ? {
              path: url(rule),
              method: "PUT",
              body: values,
              done: "Domain saved",
            }
          : {
              path: `/pihole/domains/${type}/${kind}`,
              body: { domain: text(data, "domain"), ...values },
              done: "Domain added",
            }
      }}
    >
      {rule ? (
        <p className="font-mono text-sm break-all">{rule.domain}</p>
      ) : (
        <TextField
          label="Domain"
          name="domain"
          required
          autoFocus
          placeholder={
            kind === "exact" ? "ads.example.com" : "(^|\\.)example\\.com$"
          }
        />
      )}
      <div className="grid grid-cols-2 gap-4">
        <Labelled label="Action">
          <OptionSelect
            label="Action"
            className="w-full"
            value={type}
            onChange={setType}
            options={TYPES}
          />
        </Labelled>
        <Labelled label="Match">
          <OptionSelect
            label="Match"
            className="w-full"
            value={kind}
            onChange={setKind}
            options={KINDS}
          />
        </Labelled>
      </div>
      <TextField
        label="Comment"
        name="comment"
        defaultValue={rule?.comment ?? ""}
      />
      <Labelled label="Groups">
        <GroupPicker selected={rule?.groups ?? [0]} />
      </Labelled>
    </FormDialog>
  )
}

function DnsDomains() {
  const query = useQuery(queries.pihole<{ domains: DomainRule[] }>("domains"))
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<DomainRule | "new" | null>(null)
  const { mutate } = useAction()
  const confirm = useConfirm()
  const names = useGroupNames()
  const columns = useMemo<Column<DomainRule>[]>(
    () => [
      {
        id: "domain",
        header: "Domain",
        accessorFn: (d) => `${d.domain} ${d.comment ?? ""}`,
        cell: ({ row: { original: d } }) => (
          <div className="grid grid-cols-1">
            <span className="truncate">{d.domain}</span>
            {d.comment && (
              <span className="truncate text-[13px] text-muted-foreground">
                {d.comment}
              </span>
            )}
          </div>
        ),
      },
      {
        id: "type",
        header: "Action",
        accessorFn: (d) => (d.type === "deny" ? "Block" : "Allow"),
      },
      {
        id: "kind",
        header: "Match",
        accessorFn: (d) => (d.kind === "exact" ? "Exact" : "Regex"),
      },
      { id: "groups", header: "Groups", accessorFn: (d) => names(d.groups) },
      {
        accessorKey: "enabled",
        header: "On",
        cell: ({ row: { original: d } }) => (
          <Switch
            aria-label={`Use ${d.domain}`}
            checked={d.enabled}
            onCheckedChange={(enabled) =>
              mutate({
                path: url(d),
                method: "PUT",
                body: body({ ...d, enabled }),
              })
            }
          />
        ),
      },
      {
        id: "menu",
        header: "",
        enableSorting: false,
        cell: ({ row: { original: d } }) => (
          <RowMenu
            label={d.domain}
            items={[
              { label: "Edit", run: () => setEditing(d) },
              {
                label: "Delete",
                danger: true,
                run: async () => {
                  if (
                    await confirm({
                      title: "Delete this domain?",
                      body: d.domain,
                      action: "Delete",
                    })
                  )
                    mutate({
                      path: url(d),
                      method: "DELETE",
                      done: "Domain deleted",
                    })
                },
              },
            ]}
          />
        ),
      },
    ],
    [names, mutate, confirm]
  )
  return (
    <>
      <div className="flex justify-between gap-2">
        <Input
          className="w-56"
          placeholder="Filter"
          aria-label="Filter domains"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button onClick={() => setEditing("new")}>Add domain</Button>
      </div>
      <Panel flush>
        <Load query={query}>
          {(d) => (
            <DataTable
              data={d.domains}
              columns={columns}
              search={search}
              rowId={id}
              widths={WIDTHS}
              drop={DROP}
              empty="No domains"
            />
          )}
        </Load>
      </Panel>
      {editing && (
        <DomainDialog
          rule={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/pihole/domains")({
  loader: load([queries.pihole("domains"), queries.pihole("groups")]),
  component: DnsDomains,
})

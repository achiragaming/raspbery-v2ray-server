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
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type DnsList } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { ago, count } from "@/lib/format"

const TYPES = [
  { value: "block", label: "Block" },
  { value: "allow", label: "Allow" },
]
const STATUS: Record<number, string> = {
  1: "Downloaded",
  2: "Unchanged",
  3: "Unavailable, using cached copy",
  4: "Unavailable",
}
const url = (l: DnsList) =>
  `/pihole/lists/${encodeURIComponent(l.address)}?type=${l.type}`
const id = (l: DnsList) => String(l.id)
const WIDTHS = [0, 90, 104, 110, 140, 72, 76]
const DROP = ["date_updated", "number", "type", "groups", "enabled"]

function ListDialog({
  list,
  onClose,
}: {
  list: DnsList | null
  onClose: () => void
}) {
  const [type, setType] = useState<string>(list?.type ?? "block")
  return (
    <FormDialog
      title={list ? "Edit list" : "Add list"}
      action={list ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const values = {
          type,
          comment: text(data, "comment") || null,
          groups: pickedGroups(data),
          enabled: list?.enabled ?? true,
        }
        return list
          ? { path: url(list), method: "PUT", body: values, done: "List saved" }
          : {
              path: `/pihole/lists?type=${type}`,
              body: { address: text(data, "address"), ...values },
              done: "List added",
            }
      }}
    >
      {list ? (
        <p className="font-mono text-sm break-all">{list.address}</p>
      ) : (
        <TextField
          label="URL"
          name="address"
          type="url"
          required
          autoFocus
          placeholder="https://"
        />
      )}
      <Labelled label="Action">
        <OptionSelect
          label="Action"
          className="w-full"
          value={type}
          onChange={setType}
          options={TYPES}
        />
      </Labelled>
      <TextField
        label="Comment"
        name="comment"
        defaultValue={list?.comment ?? ""}
      />
      <Labelled label="Groups">
        <GroupPicker selected={list?.groups ?? [0]} />
      </Labelled>
    </FormDialog>
  )
}

function DnsLists() {
  const query = useQuery(queries.pihole<{ lists: DnsList[] }>("lists", 10_000))
  const update = useQuery(queries.listsUpdate)
  const [editing, setEditing] = useState<DnsList | "new" | null>(null)
  const { mutate } = useAction()
  const confirm = useConfirm()
  const names = useGroupNames()
  const state = update.data?.state ?? ""
  const running = state === "running"
  const columns = useMemo<Column<DnsList>[]>(
    () => [
      {
        accessorKey: "address",
        header: "List",
        cell: ({ row: { original: l } }) => (
          <div className="grid grid-cols-1">
            <span className="truncate" title={l.address}>
              {l.comment || l.address.replace(/^https?:\/\//, "")}
            </span>
            <span className="truncate text-[13px] text-muted-foreground">
              {l.comment
                ? l.address.replace(/^https?:\/\//, "")
                : (STATUS[l.status] ?? "Not downloaded")}
            </span>
          </div>
        ),
      },
      {
        id: "type",
        header: "Action",
        accessorFn: (l) => (l.type === "block" ? "Block" : "Allow"),
      },
      {
        accessorKey: "number",
        header: "Domains",
        cell: ({ row }) => (
          <span className="tabular-nums">{count(row.original.number)}</span>
        ),
      },
      {
        accessorKey: "date_updated",
        header: "Updated",
        cell: ({ row: { original: l } }) => (
          <span className="text-muted-foreground">
            {l.date_updated ? ago(l.date_updated) : "Never"}
          </span>
        ),
      },
      { id: "groups", header: "Groups", accessorFn: (l) => names(l.groups) },
      {
        accessorKey: "enabled",
        header: "On",
        cell: ({ row: { original: l } }) => (
          <Switch
            aria-label={`Use ${l.address}`}
            checked={l.enabled}
            onCheckedChange={(enabled) =>
              mutate({
                path: url(l),
                method: "PUT",
                body: {
                  type: l.type,
                  comment: l.comment,
                  groups: l.groups,
                  enabled,
                },
              })
            }
          />
        ),
      },
      {
        id: "menu",
        header: "",
        enableSorting: false,
        cell: ({ row: { original: l } }) => (
          <RowMenu
            label={l.address}
            items={[
              { label: "Edit", run: () => setEditing(l) },
              {
                label: "Delete",
                danger: true,
                run: async () => {
                  if (
                    await confirm({
                      title: "Delete this list?",
                      body: l.address,
                      action: "Delete",
                    })
                  )
                    mutate({
                      path: url(l),
                      method: "DELETE",
                      done: "List deleted",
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
      <div className="flex flex-wrap items-center justify-end gap-2">
        {state.startsWith("failed") && (
          <span className="mr-auto text-sm text-destructive">
            Update {state}
          </span>
        )}
        <Button
          variant="outline"
          className="w-28"
          disabled={running}
          onClick={() => mutate({ path: "/lists-update" })}
        >
          {running ? "Updating" : "Update lists"}
        </Button>
        <Button onClick={() => setEditing("new")}>Add list</Button>
      </div>
      <Panel flush>
        <Load query={query}>
          {(d) => (
            <DataTable
              data={d.lists}
              columns={columns}
              rowId={id}
              widths={WIDTHS}
              drop={DROP}
              empty="No lists"
            />
          )}
        </Load>
      </Panel>
      {editing && (
        <ListDialog
          list={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/pihole/lists")({
  loader: load([
    queries.pihole("lists"),
    queries.pihole("groups"),
    queries.listsUpdate,
  ]),
  component: DnsLists,
})

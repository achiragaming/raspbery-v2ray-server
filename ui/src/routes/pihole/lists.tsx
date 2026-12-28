import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import {
  GroupPicker,
  pickedGroups,
  useGroupNames,
} from "@/components/group-picker"
import { OptionSelect } from "@/components/option-select"
import { BlockIcon, CheckIcon, PlusIcon, RestartIcon } from "@/components/icons"
import { Blank, Item, Load, Page, Panel, Round } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Facts, Sheet } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type DnsList } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { ago, count } from "@/lib/format"
import { cn } from "@/lib/utils"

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
const nameOf = (l: DnsList) =>
  l.comment || l.address.replace(/^https?:\/\//, "")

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
  const [open, setOpen] = useState<number | null>(null)
  const [editing, setEditing] = useState<DnsList | "new" | null>(null)
  const { mutate } = useAction()
  const confirm = useConfirm()
  const names = useGroupNames()
  const state = update.data?.state ?? ""
  const running = state === "running"
  const all = query.data?.lists
  const failed = all?.filter((l) => l.enabled && l.status > 2).length
  const remove = async (l: DnsList) => {
    if (
      await confirm({
        title: "Delete this list?",
        body: l.address,
        action: "Delete",
      })
    )
      mutate({ path: url(l), method: "DELETE", done: "List deleted" })
  }
  return (
    <Page
      title="Lists"
      actions={
        <>
          <Button
            variant="secondary"
            className="w-36"
            disabled={running}
            onClick={() => mutate({ path: "/lists-update" })}
          >
            <RestartIcon className={cn(running && "animate-spin")} />
            {running ? "Updating" : "Update lists"}
          </Button>
          <Button onClick={() => setEditing("new")}>
            <PlusIcon />
            Add list
          </Button>
        </>
      }
    >
      {(state.startsWith("failed") || !!failed) && (
        <p className="rounded-[1.75rem] bg-destructive/12 px-6 py-4 text-sm text-destructive">
          {state.startsWith("failed")
            ? `Update ${state}`
            : `${failed} ${failed === 1 ? "list" : "lists"} couldn't be downloaded`}
        </p>
      )}
      <Panel flush>
        <Load query={query}>
          {(d) =>
            d.lists.length ? (
              <ul className="divide-y">
                {d.lists.map((l) => (
                  <Item
                    key={l.id}
                    lead={
                      <Round
                        icon={l.type === "block" ? BlockIcon : CheckIcon}
                        className={cn(!l.enabled && "opacity-50")}
                      />
                    }
                    title={nameOf(l)}
                    text={`${count(l.number)} domains${l.type === "allow" ? " allowed" : ""}`}
                    onOpen={() => setOpen(l.id)}
                  >
                    {l.enabled && l.status > 2 && (
                      <Badge variant="destructive">Unavailable</Badge>
                    )}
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
                  </Item>
                ))}
              </ul>
            ) : (
              <Blank>No lists</Blank>
            )
          }
        </Load>
      </Panel>
      <Sheet
        item={all?.find((l) => l.id === open)}
        onClose={() => setOpen(null)}
        title={nameOf}
        detail={(l) => (l.enabled ? "On" : "Off")}
        footer={(l) => (
          <>
            <Button onClick={() => setEditing(l)}>Edit</Button>
            <Button variant="destructive" onClick={() => void remove(l)}>
              Delete
            </Button>
          </>
        )}
      >
        {(l) => (
          <Facts
            rows={[
              ["Domains", count(l.number)],
              ["Does", l.type === "block" ? "Block" : "Allow"],
              ["Updated", l.date_updated ? ago(l.date_updated) : "Never"],
              ["Last try", STATUS[l.status] ?? "Not downloaded"],
              ["Groups", names(l.groups)],
              ["From", l.address],
            ]}
          />
        )}
      </Sheet>
      {editing && (
        <ListDialog
          list={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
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

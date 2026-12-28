import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { ArrowDownIcon, PinIcon, PlusIcon } from "@/components/icons"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { OrderedPicker } from "@/components/ordered-picker"
import { OptionSelect } from "@/components/option-select"
import { Dot, Enter, Load, Page } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/sheet"
import {
  queries,
  useAction,
  type Group,
  type GroupKind,
  type Proxies,
  type Routing,
} from "@/lib/api"
import { useQuery } from "@/lib/query"
import { targetName } from "@/lib/format"
import { GROUP_KINDS } from "@/lib/rules"
import { cn } from "@/lib/utils"

const STRATEGIES = [
  { value: "consistent-hashing", label: "Consistent hashing" },
  { value: "sticky-sessions", label: "Sticky sessions" },
  { value: "round-robin", label: "Round robin" },
]
const EMPTY: Group = {
  name: "",
  kind: "fallback",
  members: [],
  url: "",
  strategy: "",
  tolerance: 50,
}

function GroupDialog({
  routing,
  group,
  onClose,
}: {
  routing: Routing
  group: Group | null
  onClose: () => void
}) {
  const old = group ?? EMPTY
  const isVpn = old.name === "VPN"
  const [kind, setKind] = useState(old.kind)
  const [members, setMembers] = useState(old.members)
  const [strategy, setStrategy] = useState(old.strategy || STRATEGIES[0].value)
  const nodes = routing.nodes.map((n) => n.name)
  const groups = routing.groups.map((g) => g.name).filter((n) => n !== old.name)
  // Only the first hop of a chain can be a group.
  const options =
    kind === "chain"
      ? members.length
        ? nodes
        : [...groups, ...nodes]
      : [...nodes, ...groups, "DIRECT", "REJECT"]
  return (
    <FormDialog
      title={group ? `Edit ${old.name}` : "Add group"}
      action={group ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => ({
        path: group ? `/groups/${encodeURIComponent(old.name)}` : "/groups",
        method: group ? "PUT" : "POST",
        body: {
          name: isVpn ? "VPN" : text(data, "name"),
          kind,
          members,
          url: text(data, "url"),
          strategy: kind === "load-balance" ? strategy : "",
          tolerance: Number(data.get("tolerance") ?? old.tolerance),
        },
        done: group ? "Group saved" : "Group added",
      })}
    >
      {!isVpn && (
        <TextField
          label="Name"
          name="name"
          required
          maxLength={60}
          defaultValue={old.name}
        />
      )}
      <Labelled label="Type">
        <OptionSelect
          label="Type"
          className="w-full"
          value={kind}
          onChange={(k) => setKind(k as GroupKind)}
          options={(Object.keys(GROUP_KINDS) as GroupKind[])
            .filter((k) => !isVpn || k !== "chain")
            .map((k) => ({ value: k, label: GROUP_KINDS[k] }))}
        />
      </Labelled>
      <Labelled label={kind === "chain" ? "Hops" : "Members"}>
        <OrderedPicker
          value={members}
          onChange={setMembers}
          options={options}
          add={kind === "chain" ? "Add hop" : "Add member"}
        />
      </Labelled>
      {kind === "load-balance" && (
        <Labelled label="Strategy">
          <OptionSelect
            label="Strategy"
            className="w-full"
            value={strategy}
            onChange={setStrategy}
            options={STRATEGIES}
          />
        </Labelled>
      )}
      {kind === "url-test" && (
        <TextField
          label="Tolerance (ms)"
          name="tolerance"
          type="number"
          min={0}
          max={10000}
          defaultValue={old.tolerance}
        />
      )}
      {!["chain", "select"].includes(kind) && (
        <TextField
          label="Test URL"
          name="url"
          type="url"
          defaultValue={old.url}
          placeholder="Default"
        />
      )}
    </FormDialog>
  )
}

function latency(p?: Proxies[string]) {
  return p?.delay ? `${p.delay} ms` : p?.alive === false ? "Down" : "–"
}

function Inside({ group, proxies }: { group: Group; proxies: Proxies }) {
  const { mutate, isPending } = useAction()
  const live = proxies[group.name]
  if (group.kind === "chain")
    return (
      <ol className="grid gap-1 text-sm">
        {["Gateway", ...group.members, "Internet"].map((m, i, all) => (
          <li key={m} className="grid justify-items-center gap-1">
            <span
              className={cn(
                "w-full rounded-full bg-foreground/[0.06] px-4 py-2.5 text-center",
                (!i || i === all.length - 1) &&
                  "bg-transparent text-muted-foreground"
              )}
            >
              {m}
            </span>
            {i < all.length - 1 && (
              <ArrowDownIcon className="size-4 text-muted-foreground" />
            )}
          </li>
        ))}
      </ol>
    )
  return (
    <ul className="divide-y rounded-3xl bg-foreground/[0.04]">
      {group.members.map((m) => {
        const p = proxies[m]
        const used = live?.now === m
        const pinned = live?.pinned === m && group.kind !== "select"
        const fixed = ["DIRECT", "REJECT"].includes(m)
        return (
          <li
            key={m}
            className="flex h-14 items-center gap-3 pr-3 pl-4 text-sm"
          >
            <Dot ok={fixed ? null : (p?.alive ?? null)} live={used} />
            <span className="flex min-w-0 flex-1 items-center gap-2">
              <span className={cn("truncate", used && "font-medium")}>
                {targetName(m)}
              </span>
              {pinned && (
                <PinIcon
                  className="size-3.5 text-muted-foreground"
                  aria-label="Pinned"
                />
              )}
            </span>
            <span className="text-muted-foreground tabular-nums">
              {fixed ? "" : latency(p)}
            </span>
            {group.kind !== "load-balance" && (
              <Button
                variant={used ? "lime" : "secondary"}
                size="sm"
                className="w-18"
                disabled={
                  isPending || (used && (group.kind === "select" || pinned))
                }
                onClick={() =>
                  mutate({
                    path: `/proxies/${encodeURIComponent(group.name)}/pick`,
                    body: { target: m },
                    done: `${group.name} uses ${targetName(m)}`,
                  })
                }
              >
                {used ? "In use" : "Use"}
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Groups() {
  const query = useQuery(queries.routing)
  const proxies = useQuery(queries.proxies).data ?? {}
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<Group | "new" | null>(null)
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const remove = async ({ name }: Group) => {
    if (await confirm({ title: `Delete ${name}?`, action: "Delete" }))
      mutate({
        path: `/groups/${encodeURIComponent(name)}`,
        method: "DELETE",
        done: "Group deleted",
      })
  }
  return (
    <Page
      title="Groups"
      actions={
        <Button disabled={!query.data} onClick={() => setEditing("new")}>
          <PlusIcon />
          Add group
        </Button>
      }
    >
      <Load query={query}>
        {(r) => (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-3">
            {r.groups.map((g) => {
              const live = proxies[g.name]
              return (
                <li key={g.name}>
                  <button
                    type="button"
                    onClick={() => setOpen(g.name)}
                    className="group/tile grid h-52 w-full content-between rounded-[1.75rem] border bg-card p-5 text-left transition-colors duration-300 outline-none hover:border-foreground/20 focus-visible:border-ring"
                  >
                    <span className="flex items-start justify-between">
                      <span className="grid min-w-0 grid-cols-1 gap-0.5">
                        <span className="truncate font-display text-2xl font-semibold tracking-tight">
                          {g.name}
                        </span>
                        <span className="text-[13px] text-muted-foreground">
                          {GROUP_KINDS[g.kind]}
                        </span>
                      </span>
                      <Enter />
                    </span>
                    <span className="grid grid-cols-1 gap-3">
                      <span className="flex items-center justify-between gap-3 text-sm">
                        <span className="truncate">
                          {g.kind === "chain"
                            ? g.members.join(" → ")
                            : g.kind === "load-balance"
                              ? "All at once"
                              : live?.now
                                ? targetName(live.now)
                                : "–"}
                        </span>
                        <span className="shrink-0 text-muted-foreground tabular-nums">
                          {latency(live)}
                        </span>
                      </span>
                      <span className="flex gap-1" aria-hidden>
                        {g.members.map((m) => (
                          <span
                            key={m}
                            className={cn(
                              "h-2 flex-1 rounded-full transition-colors duration-500",
                              proxies[m]?.alive === false
                                ? "bg-destructive"
                                : live?.now === m ||
                                    ["chain", "load-balance"].includes(g.kind)
                                  ? "bg-lime"
                                  : "bg-foreground/15"
                            )}
                          />
                        ))}
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </Load>
      <Sheet
        item={query.data?.groups.find((g) => g.name === open)}
        onClose={() => setOpen(null)}
        title={(g) => g.name}
        detail={(g) => `${GROUP_KINDS[g.kind]}, ${latency(proxies[g.name])}`}
        footer={(g) => (
          <>
            <Button onClick={() => setEditing(g)}>Edit</Button>
            <Button
              variant="secondary"
              disabled={isPending}
              onClick={() =>
                mutate({ path: `/proxies/${encodeURIComponent(g.name)}/test` })
              }
            >
              Test
            </Button>
            {!!proxies[g.name]?.pinned && g.kind !== "select" && (
              <Button
                variant="secondary"
                disabled={isPending}
                onClick={() =>
                  mutate({
                    path: `/proxies/${encodeURIComponent(g.name)}/pick`,
                    body: { target: null },
                    done: `${g.name} unpinned`,
                  })
                }
              >
                Unpin
              </Button>
            )}
            {g.name !== "VPN" && (
              <Button variant="destructive" onClick={() => void remove(g)}>
                Delete
              </Button>
            )}
          </>
        )}
      >
        {(g) => <Inside group={g} proxies={proxies} />}
      </Sheet>
      {editing && query.data && (
        <GroupDialog
          routing={query.data}
          group={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  )
}

export const Route = createFileRoute("/clash/groups")({
  loader: load([queries.routing, queries.proxies]),
  component: Groups,
})

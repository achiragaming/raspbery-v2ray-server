import { createFileRoute } from "@tanstack/react-router"
import { PublicIp } from "@/components/public-ip"
import { load } from "@/lib/load"
import { ChevronRightIcon, PinIcon } from "@/components/icons"
import { Fragment, useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { OrderedPicker } from "@/components/ordered-picker"
import { OptionSelect } from "@/components/option-select"
import { Dot, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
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

function GroupPanel({
  group,
  proxies,
  onEdit,
}: {
  group: Group
  proxies: Proxies
  onEdit: () => void
}) {
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const live = proxies[group.name]
  const path = `/proxies/${encodeURIComponent(group.name)}`
  const isChain = group.kind === "chain"
  const pick = (target: string | null) =>
    mutate({
      path: `${path}/pick`,
      body: { target },
      done: target
        ? `${group.name} uses ${targetName(target)}`
        : `${group.name} unpinned`,
    })
  const remove = async () => {
    if (await confirm({ title: `Delete ${group.name}?`, action: "Delete" }))
      mutate({
        path: `/groups/${encodeURIComponent(group.name)}`,
        method: "DELETE",
        done: "Group deleted",
      })
  }
  return (
    <Panel
      title={<PublicIp kind="group" name={group.name} />}
      detail={GROUP_KINDS[group.kind]}
      flush
      actions={
        <>
          <span className="w-16 text-right text-sm text-muted-foreground tabular-nums">
            {latency(live)}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={isPending}
            onClick={() => mutate({ path: `${path}/test` })}
          >
            Test
          </Button>
          <RowMenu
            label={group.name}
            items={[
              { label: "Edit", run: onEdit },
              !!live?.pinned &&
                group.kind !== "select" && {
                  label: "Unpin",
                  run: () => pick(null),
                },
              group.name !== "VPN" && {
                label: "Delete",
                run: remove,
                danger: true,
              },
            ]}
          />
        </>
      }
    >
      {isChain ? (
        <div className="flex flex-wrap items-center gap-2 p-6 text-sm">
          <span className="text-muted-foreground">Gateway</span>
          {group.members.map((m) => (
            <Fragment key={m}>
              <ChevronRightIcon
                className="size-4 text-muted-foreground"
                aria-hidden
              />
              <span className="rounded-md border px-2.5 py-1">{m}</span>
            </Fragment>
          ))}
          <ChevronRightIcon
            className="size-4 text-muted-foreground"
            aria-hidden
          />
          <span className="text-muted-foreground">Internet</span>
        </div>
      ) : (
        <ul className="divide-y">
          {group.members.map((m) => {
            const p = proxies[m]
            const used = live?.now === m
            const fixed = ["DIRECT", "REJECT"].includes(m)
            return (
              <li
                key={m}
                className="flex h-12 items-center gap-3 pr-4 pl-6 text-sm"
              >
                <Dot ok={fixed ? null : (p?.alive ?? null)} />
                <span
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-2",
                    used && "font-medium"
                  )}
                >
                  <span className="truncate">{targetName(m)}</span>
                  {used && (
                    <span className="text-[13px] font-normal text-muted-foreground">
                      Active
                    </span>
                  )}
                  {live?.pinned === m && group.kind !== "select" && (
                    <PinIcon
                      className="size-3.5 text-muted-foreground"
                      aria-label="Pinned"
                    />
                  )}
                </span>
                <span className="w-16 text-right text-muted-foreground tabular-nums">
                  {fixed ? "" : latency(p)}
                </span>
                {group.kind !== "load-balance" && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={
                      isPending ||
                      (used && (group.kind === "select" || live?.pinned === m))
                    }
                    onClick={() => pick(m)}
                  >
                    Use
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}

function Groups() {
  const query = useQuery(queries.routing)
  const proxies = useQuery(queries.proxies)
  const [editing, setEditing] = useState<Group | "new" | null>(null)
  return (
    <>
      <div className="flex justify-end">
        <Button disabled={!query.data} onClick={() => setEditing("new")}>
          Add group
        </Button>
      </div>
      <Load query={query}>
        {(r) =>
          r.groups.map((g) => (
            <GroupPanel
              key={g.name}
              group={g}
              proxies={proxies.data ?? {}}
              onEdit={() => setEditing(g)}
            />
          ))
        }
      </Load>
      {editing && query.data && (
        <GroupDialog
          routing={query.data}
          group={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/clash/groups")({
  loader: load([queries.routing, queries.proxies]),
  component: Groups,
})

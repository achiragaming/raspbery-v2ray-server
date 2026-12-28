import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import {
  GlobeIcon,
  GripVerticalIcon,
  LockIcon,
  MonitorSmartphoneIcon,
  PlusIcon,
} from "@/components/icons"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { move } from "@/components/ordered-picker"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Blank, Door, Load, Page, Panel, Round } from "@/components/panel"
import { DefaultRoute } from "@/components/route-select"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type Routing, type Rule } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { targetName } from "@/lib/format"
import { KINDS } from "@/lib/rules"
import { cn } from "@/lib/utils"

const NEW: Rule = {
  kind: "DOMAIN-SUFFIX",
  value: "",
  from: "",
  target: "DIRECT",
  enabled: true,
  note: "",
}

function RuleDialog({
  routing,
  index,
  onClose,
}: {
  routing: Routing
  index: number
  onClose: () => void
}) {
  const old = routing.rules[index] ?? NEW
  const [kind, setKind] = useState(old.kind)
  const [target, setTarget] = useState(old.target)
  const [set, setSet] = useState(
    old.kind === "RULE-SET" ? old.value : (routing.rule_sets[0]?.name ?? "")
  )
  const isNew = index >= routing.rules.length
  return (
    <FormDialog
      title={isNew ? "Add rule" : "Edit rule"}
      action={isNew ? "Add" : "Save"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const rule = {
          ...old,
          kind,
          target,
          value: kind === "RULE-SET" ? set : text(data, "value"),
          from: text(data, "from"),
          note: text(data, "note"),
        }
        const rules = isNew
          ? [rule, ...routing.rules]
          : routing.rules.with(index, rule)
        return {
          path: "/rules",
          method: "PUT",
          body: rules,
          done: isNew ? "Rule added" : "Rule saved",
        }
      }}
    >
      <Labelled label="Type">
        <OptionSelect
          label="Type"
          className="w-full"
          value={kind}
          onChange={setKind}
          options={routing.kinds.map((k) => ({
            value: k,
            label: KINDS[k]?.[0] ?? k,
          }))}
        />
      </Labelled>
      {kind === "RULE-SET" ? (
        <Labelled label="Rule set">
          {routing.rule_sets.length ? (
            <OptionSelect
              label="Rule set"
              className="w-full"
              value={set}
              onChange={setSet}
              options={routing.rule_sets.map((s) => ({
                value: s.name,
                label: s.name,
              }))}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              No rule sets yet.{" "}
              <Link
                to="/clash/rule-sets"
                className="text-foreground underline underline-offset-4"
              >
                Add one
              </Link>
            </p>
          )}
        </Labelled>
      ) : (
        <TextField
          key={kind}
          label="Value"
          name="value"
          required
          autoFocus
          defaultValue={kind === old.kind ? old.value : ""}
          placeholder={KINDS[kind]?.[1]}
        />
      )}
      <TextField
        label="Source IP"
        name="from"
        defaultValue={old.from}
        placeholder="Any"
      />
      <Labelled label="Route">
        <OptionSelect
          label="Route"
          className="w-full"
          value={target}
          onChange={setTarget}
          options={targetOptions(routing.targets)}
        />
      </Labelled>
      <TextField
        label="Note"
        name="note"
        defaultValue={old.note}
        maxLength={120}
      />
    </FormDialog>
  )
}

function RuleList({
  routing,
  search,
  onEdit,
}: {
  routing: Routing
  search: string
  onEdit: (index: number) => void
}) {
  const { mutate, isPending, variables } = useAction()
  const confirm = useConfirm()
  const [dragged, setDragged] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  // Shows the new order at once instead of after Clash took it.
  const rules =
    isPending && variables?.path === "/rules"
      ? (variables.body as Rule[])
      : routing.rules
  const save = (next: Rule[]) =>
    mutate({ path: "/rules", method: "PUT", body: next })
  const remove = async (index: number) => {
    if (
      await confirm({
        title: "Delete this rule?",
        body: rules[index].value,
        action: "Delete",
      })
    )
      save(rules.toSpliced(index, 1))
  }
  const needle = search.trim().toLowerCase()
  const has = (r: Rule) =>
    !needle ||
    `${r.value} ${r.note} ${r.from} ${targetName(r.target)} ${KINDS[r.kind]?.[0] ?? ""}`
      .toLowerCase()
      .includes(needle)
  if (needle && !rules.some(has)) return <Blank>No matches</Blank>
  return (
    <ol className="divide-y">
      {rules.map(
        (r, i) =>
          has(r) && (
            <li
              key={`${i}-${r.kind}-${r.value}`}
              draggable={!needle}
              onDragStart={(e) => {
                setDragged(i)
                e.dataTransfer.effectAllowed = "move"
              }}
              onDragOver={(e) => {
                e.preventDefault()
                setOver(i)
              }}
              onDragEnd={() => {
                setDragged(null)
                setOver(null)
              }}
              onDrop={() =>
                dragged !== null &&
                dragged !== i &&
                save(move(rules, dragged, i))
              }
              className={cn(
                "relative flex min-h-17 items-center gap-3 py-2.5 pr-5 pl-3 text-sm transition-colors has-[>button:hover]:bg-foreground/[0.03]",
                dragged === i && "opacity-40",
                over === i &&
                  dragged !== null &&
                  dragged !== i &&
                  "bg-lime-soft",
                !r.enabled && "text-muted-foreground"
              )}
            >
              <GripVerticalIcon
                className="size-4 shrink-0 cursor-grab text-muted-foreground max-sm:hidden"
                aria-hidden
              />
              <span className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
                <span className="truncate font-medium">{r.value}</span>
                <span className="truncate text-[13px] text-muted-foreground">
                  {[
                    r.note || (KINDS[r.kind]?.[0] ?? r.kind),
                    r.from && `from ${r.from}`,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </span>
              <button
                type="button"
                aria-label={`Edit ${r.value}`}
                className="absolute inset-0 outline-none focus-visible:bg-foreground/5"
                onClick={() => onEdit(i)}
              />
              <span className="relative flex shrink-0 items-center gap-3">
                <OptionSelect
                  label={`Route for ${r.value}`}
                  className="w-24 sm:w-40"
                  value={r.target}
                  options={targetOptions(routing.targets)}
                  onChange={(target) => save(rules.with(i, { ...r, target }))}
                />
                <Switch
                  aria-label={`Use the rule for ${r.value}`}
                  checked={r.enabled}
                  onCheckedChange={(enabled) =>
                    save(rules.with(i, { ...r, enabled }))
                  }
                />
                <RowMenu
                  label={r.value}
                  items={[
                    { label: "Edit", run: () => onEdit(i) },
                    {
                      label: "Move up",
                      run: () => save(move(rules, i, i - 1)),
                      disabled: i === 0,
                    },
                    {
                      label: "Move down",
                      run: () => save(move(rules, i, i + 1)),
                      disabled: i === rules.length - 1,
                    },
                    { label: "Delete", run: () => remove(i), danger: true },
                  ]}
                />
              </span>
            </li>
          )
      )}
    </ol>
  )
}

function Rules() {
  const query = useQuery(queries.routing)
  const system = useQuery(queries.system).data
  const devices = useQuery(queries.devices).data?.devices
  const own = devices?.filter((d) => d.target && d.target !== "DEFAULT").length
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<number | null>(null)
  return (
    <Page
      title="Rules"
      actions={
        <>
          <Input
            type="search"
            className="w-56"
            placeholder="Find"
            aria-label="Find a rule"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button
            disabled={!query.data}
            onClick={() => setEditing(query.data!.rules.length)}
          >
            <PlusIcon />
            Add rule
          </Button>
        </>
      }
    >
      <Door
        to="/common/system"
        icon={LockIcon}
        title="System rules come first"
        detail={system && `${system.rules.length} rules`}
      />
      <Panel flush>
        <Load query={query}>
          {(r) =>
            r.rules.length ? (
              <RuleList routing={r} search={search} onEdit={setEditing} />
            ) : (
              <Blank>No rules yet</Blank>
            )
          }
        </Load>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-2">
        <Door
          to="/common/devices"
          icon={MonitorSmartphoneIcon}
          title="Then the routes of devices"
          detail={
            own === undefined
              ? ""
              : own
                ? `${own} have their own`
                : "None has its own"
          }
        />
        <div className="flex min-h-20 items-center gap-4 rounded-[1.75rem] border bg-card px-5">
          <Round icon={GlobeIcon} />
          <span className="min-w-0 flex-1 text-sm font-medium">
            Everything else
          </span>
          <DefaultRoute className="w-40" />
        </div>
      </div>
      {editing !== null && query.data && (
        <RuleDialog
          routing={query.data}
          index={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  )
}

export const Route = createFileRoute("/clash/rules")({
  loader: load([queries.routing, queries.system, queries.devices]),
  component: Rules,
})

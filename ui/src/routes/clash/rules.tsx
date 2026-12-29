import { Link, createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { GripVerticalIcon, LockIcon } from "@/components/icons"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { move } from "@/components/ordered-picker"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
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

const cell = "px-3 text-sm"

function RuleTable({
  routing,
  onEdit,
}: {
  routing: Routing
  onEdit: (index: number) => void
}) {
  const { mutate, isPending, variables } = useAction()
  const confirm = useConfirm()
  const system = useQuery(queries.system).data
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
  return (
    <div className="@container">
      <table
        className={cn(
          "w-full table-fixed",
          // Without room for the columns, each rule takes two lines.
          "@max-2xl:block @max-2xl:[&_tbody]:block @max-2xl:[&_td]:block @max-2xl:[&_thead]:hidden @max-2xl:[&_tr]:flex @max-2xl:[&_tr]:h-auto @max-2xl:[&_tr]:min-h-14 @max-2xl:[&_tr]:flex-wrap @max-2xl:[&_tr]:items-center @max-2xl:[&_tr]:gap-y-1 @max-2xl:[&_tr]:py-2.5"
        )}
      >
        <thead>
          <tr className="h-10 border-b text-left text-[13px] text-muted-foreground [&_th]:px-3 [&_th]:font-normal">
            <th className="w-10" aria-label="Order" />
            <th>Match</th>
            <th className="w-36">Source</th>
            <th className="w-46">Route</th>
            <th className="w-16">On</th>
            <th className="w-14" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {system?.rules.map((r) => (
            <tr key={r.what + r.value} className="h-14 bg-muted/20">
              <td className="w-10 pl-4 text-muted-foreground">
                <LockIcon className="size-4" />
              </td>
              <td
                className={cn(cell, "@max-2xl:w-[calc(100%-2.5rem)]")}
                colSpan={2}
              >
                <span className="grid grid-cols-1">
                  <span className="truncate">{r.value}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {r.what}
                  </span>
                </span>
              </td>
              <td className={cn(cell, "pl-6 @max-2xl:ml-10 @max-2xl:pl-3")}>
                {targetName(r.target)}
              </td>
              <td className={cell} colSpan={2}>
                <Link
                  to={
                    r.what === "Local name"
                      ? "/pihole/records"
                      : "/common/system"
                  }
                  className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                >
                  {r.what === "Local name" ? "Records" : "System"}
                </Link>
              </td>
            </tr>
          ))}
          {rules.map((r, i) => (
            <tr
              key={`${i}-${r.kind}-${r.value}`}
              draggable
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
                "h-14",
                dragged === i && "opacity-40",
                over === i && dragged !== null && dragged !== i && "bg-accent",
                !r.enabled && "text-muted-foreground"
              )}
            >
              <td className="w-10 cursor-grab pl-4 text-muted-foreground">
                <GripVerticalIcon className="size-4" aria-hidden />
              </td>
              <td className={cn(cell, "@max-2xl:w-[calc(100%-6rem)]")}>
                <button
                  type="button"
                  className="grid w-full grid-cols-1 text-left outline-none focus-visible:underline"
                  onClick={() => onEdit(i)}
                >
                  <span className="truncate">{r.value}</span>
                  <span className="truncate text-[13px] text-muted-foreground">
                    {r.note || (KINDS[r.kind]?.[0] ?? r.kind)}
                  </span>
                </button>
              </td>
              <td
                className={cn(
                  cell,
                  "text-muted-foreground @max-2xl:order-1 @max-2xl:ml-10"
                )}
              >
                {r.from || "Any"}
              </td>
              <td className={cn(cell, "@max-2xl:order-1")}>
                <OptionSelect
                  label={`Route for ${r.value}`}
                  className="w-36 @2xl:w-40"
                  value={r.target}
                  options={targetOptions(routing.targets)}
                  onChange={(target) => save(rules.with(i, { ...r, target }))}
                />
              </td>
              <td className={cn(cell, "@max-2xl:order-1")}>
                <Switch
                  aria-label={`Use the rule for ${r.value}`}
                  checked={r.enabled}
                  onCheckedChange={(enabled) =>
                    save(rules.with(i, { ...r, enabled }))
                  }
                />
              </td>
              <td className="w-14 pr-4">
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
              </td>
            </tr>
          ))}
          <tr className="h-14 text-muted-foreground">
            <td className="w-10" />
            <td className={cell} colSpan={2}>
              Device routes
            </td>
            <td className={cell} colSpan={3}>
              <Link
                to="/clash/devices"
                className="text-foreground underline-offset-4 hover:underline"
              >
                Devices
              </Link>
            </td>
          </tr>
          <tr className="h-14">
            <td className="w-10" />
            <td className={cell} colSpan={2}>
              Default
            </td>
            <td className={cell} colSpan={3}>
              <OptionSelect
                label="Default route"
                className="w-40"
                value={routing.default}
                options={targetOptions(
                  routing.targets.filter((t) => t !== "REJECT")
                )}
                onChange={(target) =>
                  mutate({ path: "/default", body: { target } })
                }
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}

function Rules() {
  const query = useQuery(queries.routing)
  const [editing, setEditing] = useState<number | null>(null)
  return (
    <>
      <Panel
        title="Rules"
        flush
        actions={
          <Button
            disabled={!query.data}
            onClick={() => setEditing(query.data!.rules.length)}
          >
            Add rule
          </Button>
        }
      >
        <Load query={query}>
          {(r) => <RuleTable routing={r} onEdit={setEditing} />}
        </Load>
      </Panel>
      {editing !== null && query.data && (
        <RuleDialog
          routing={query.data}
          index={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/clash/rules")({
  loader: load([queries.routing, queries.system]),
  component: Rules,
})

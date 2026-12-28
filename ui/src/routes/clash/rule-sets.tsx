import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { OptionSelect } from "@/components/option-select"
import { Blank, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { queries, useAction, type RuleSet } from "@/lib/api"
import { ago, count } from "@/lib/format"

const BEHAVIORS = [
  { value: "domain", label: "Domain" },
  { value: "ipcidr", label: "IP CIDR" },
  { value: "classical", label: "Classical" },
]
const FORMATS = [
  { value: "yaml", label: "YAML" },
  { value: "text", label: "Text" },
  { value: "mrs", label: "MRS" },
]
const EMPTY: RuleSet = {
  name: "",
  url: "",
  behavior: "domain",
  format: "yaml",
  hours: 24,
}

function SetDialog({
  sets,
  index,
  onClose,
}: {
  sets: RuleSet[]
  index: number
  onClose: () => void
}) {
  const old = sets[index] ?? EMPTY
  const isNew = index >= sets.length
  const [behavior, setBehavior] = useState(old.behavior)
  const [format, setFormat] = useState(old.format)
  return (
    <FormDialog
      title={isNew ? "Add rule set" : `Edit ${old.name}`}
      action={isNew ? "Add" : "Save"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const set = {
          name: isNew ? text(data, "name") : old.name,
          url: text(data, "url"),
          behavior,
          format,
          hours: Number(data.get("hours")),
        }
        return {
          path: "/rule-sets",
          method: "PUT",
          body: isNew ? [...sets, set] : sets.with(index, set),
          done: "Rule set saved",
        }
      }}
    >
      {isNew && <TextField label="Name" name="name" required maxLength={60} />}
      <TextField
        label="URL"
        name="url"
        type="url"
        required
        defaultValue={old.url}
        placeholder="https://"
      />
      <div className="grid grid-cols-2 gap-4">
        <Labelled label="Behavior">
          <OptionSelect
            label="Behavior"
            className="w-full"
            value={behavior}
            onChange={setBehavior}
            options={BEHAVIORS}
          />
        </Labelled>
        <Labelled label="Format">
          <OptionSelect
            label="Format"
            className="w-full"
            value={format}
            onChange={setFormat}
            options={FORMATS}
          />
        </Labelled>
      </div>
      <TextField
        label="Update interval (hours)"
        name="hours"
        type="number"
        min={1}
        max={720}
        required
        defaultValue={old.hours}
      />
    </FormDialog>
  )
}

function RuleSets() {
  const query = useQuery(queries.routing)
  const live = useQuery(queries.ruleSets)
  const [editing, setEditing] = useState<number | null>(null)
  const { mutate } = useAction()
  const confirm = useConfirm()
  const sets = query.data?.rule_sets ?? []
  const remove = async (index: number) => {
    if (
      await confirm({ title: `Delete ${sets[index].name}?`, action: "Delete" })
    )
      mutate({
        path: "/rule-sets",
        method: "PUT",
        body: sets.toSpliced(index, 1),
        done: "Rule set deleted",
      })
  }
  return (
    <>
      <Panel
        title="Rule sets"
        flush
        actions={
          <Button
            disabled={!query.data}
            onClick={() => setEditing(sets.length)}
          >
            Add rule set
          </Button>
        }
      >
        <Load query={query}>
          {() =>
            sets.length === 0 ? (
              <Blank>No rule sets</Blank>
            ) : (
              <ul className="divide-y">
                {sets.map((s, i) => {
                  const state = live.data?.[s.name]
                  const updated = state ? Date.parse(state.updatedAt) / 1000 : 0
                  return (
                    <li
                      key={s.name}
                      className="flex h-16 items-center gap-4 pr-4 pl-6 text-sm"
                    >
                      <div className="grid min-w-0 flex-1">
                        <span className="truncate">{s.name}</span>
                        <span className="truncate text-[13px] text-muted-foreground">
                          {s.url}
                        </span>
                      </div>
                      <div className="grid text-right tabular-nums">
                        <span>{count(state?.ruleCount)} rules</span>
                        <span className="text-[13px] text-muted-foreground">
                          {updated > 0 ? ago(updated) : "Not downloaded"}
                        </span>
                      </div>
                      <RowMenu
                        label={s.name}
                        items={[
                          { label: "Edit", run: () => setEditing(i) },
                          {
                            label: "Update now",
                            run: () =>
                              mutate({
                                path: `/rule-sets/${encodeURIComponent(s.name)}`,
                                done: "Rule set updated",
                              }),
                          },
                          {
                            label: "Delete",
                            run: () => remove(i),
                            danger: true,
                          },
                        ]}
                      />
                    </li>
                  )
                })}
              </ul>
            )
          }
        </Load>
      </Panel>
      {editing !== null && (
        <SetDialog
          sets={sets}
          index={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}

export const Route = createFileRoute("/clash/rule-sets")({
  loader: load([queries.routing, queries.ruleSets]),
  component: RuleSets,
})

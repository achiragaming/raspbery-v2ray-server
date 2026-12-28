import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { OptionSelect } from "@/components/option-select"
import { LibraryIcon, PlusIcon } from "@/components/icons"
import { Blank, Item, Load, Page, Panel, Round } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Facts, Sheet } from "@/components/ui/sheet"
import { queries, useAction, type RuleSet } from "@/lib/api"
import { useQuery } from "@/lib/query"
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
  const [open, setOpen] = useState<string | null>(null)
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
  const updated = (s: RuleSet) => {
    const time = Date.parse(live.data?.[s.name]?.updatedAt ?? "") / 1000
    return time > 0 ? ago(time) : "Not downloaded"
  }
  return (
    <Page
      title="Rule sets"
      actions={
        <Button disabled={!query.data} onClick={() => setEditing(sets.length)}>
          <PlusIcon />
          Add rule set
        </Button>
      }
    >
      <Panel flush>
        <Load query={query}>
          {({ rule_sets: sets }) =>
            sets.length === 0 ? (
              <Blank picture>
                A rule set is a list of sites from the internet that one rule
                can send one way.
              </Blank>
            ) : (
              <ul className="divide-y">
                {sets.map((s) => (
                  <Item
                    key={s.name}
                    lead={<Round icon={LibraryIcon} />}
                    title={s.name}
                    text={`${count(live.data?.[s.name]?.ruleCount)} rules`}
                    onOpen={() => setOpen(s.name)}
                  >
                    <span className="pointer-events-none text-[13px] text-muted-foreground">
                      {updated(s)}
                    </span>
                  </Item>
                ))}
              </ul>
            )
          }
        </Load>
      </Panel>
      <Sheet
        item={sets.find((s) => s.name === open)}
        onClose={() => setOpen(null)}
        title={(s) => s.name}
        detail={(s) => `${count(live.data?.[s.name]?.ruleCount)} rules`}
        footer={(s) => (
          <>
            <Button onClick={() => setEditing(sets.indexOf(s))}>Edit</Button>
            <Button
              variant="secondary"
              onClick={() =>
                mutate({
                  path: `/rule-sets/${encodeURIComponent(s.name)}`,
                  done: "Rule set updated",
                })
              }
            >
              Update now
            </Button>
            <Button
              variant="destructive"
              onClick={() => void remove(sets.indexOf(s))}
            >
              Delete
            </Button>
          </>
        )}
      >
        {(s) => (
          <Facts
            rows={[
              ["Updated", updated(s)],
              ["Again every", `${s.hours} hours`],
              [
                "Holds",
                BEHAVIORS.find((b) => b.value === s.behavior)?.label ??
                  s.behavior,
              ],
              [
                "Format",
                FORMATS.find((f) => f.value === s.format)?.label ?? s.format,
              ],
              ["From", s.url],
            ]}
          />
        )}
      </Sheet>
      {editing !== null && (
        <SetDialog
          sets={sets}
          index={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  )
}

export const Route = createFileRoute("/clash/rule-sets")({
  loader: load([queries.routing, queries.ruleSets]),
  component: RuleSets,
})

import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState } from "react"
import { ConfigDiagram } from "@/components/config-diagram"
import { useConfirm } from "@/components/confirm"
import {
  AreaField,
  FormDialog,
  Labelled,
  text,
  TextField,
} from "@/components/form"
import { OptionSelect } from "@/components/option-select"
import { PlusIcon } from "@/components/icons"
import { Load, Page, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/sheet"
import { queries, useAction, type Config } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

function NewConfig({
  configs,
  onClose,
}: {
  configs: Config[]
  onClose: () => void
}) {
  const [start, setStart] = useState(`copy:${configs[0].name}`)
  return (
    <FormDialog
      title="New config"
      action="Create"
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => ({
        path: "/configs",
        body: {
          name: text(data, "name"),
          from: start.startsWith("copy:") ? start.slice(5) : undefined,
          yaml: start === "yaml" ? String(data.get("yaml")) : undefined,
        },
        done: "Config created",
      })}
    >
      <TextField label="Name" name="name" required autoFocus maxLength={60} />
      <Labelled label="Based on">
        <OptionSelect
          label="Based on"
          className="w-full"
          value={start}
          onChange={setStart}
          options={[
            ...configs.map((c) => ({
              value: `copy:${c.name}`,
              label: `Copy of ${c.name}`,
            })),
            { value: "nodes", label: "Current nodes only" },
            { value: "yaml", label: "Clash YAML" },
          ]}
        />
      </Labelled>
      {start === "yaml" && (
        <AreaField label="YAML" name="yaml" required rows={12} />
      )}
    </FormDialog>
  )
}

function Configs() {
  const query = useQuery(queries.configs)
  const file = useQuery(queries.configFile)
  const proxies = useQuery(queries.proxies).data
  const [picked, setPicked] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const url = (name: string) => `/configs/${encodeURIComponent(name)}`
  const remove = async (name: string) => {
    if (await confirm({ title: `Delete ${name}?`, action: "Delete" }))
      mutate({ path: url(name), method: "DELETE", done: "Config deleted" })
  }
  const shown =
    query.data?.find((c) => c.name === picked) ??
    query.data?.find((c) => c.active)
  return (
    <Page
      title="Configs"
      actions={
        <>
          <Button variant="secondary" onClick={() => setReading(true)}>
            Running file
          </Button>
          <Button disabled={!query.data} onClick={() => setCreating(true)}>
            <PlusIcon />
            New config
          </Button>
        </>
      }
    >
      <Load query={query}>
        {(configs) => (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
            {configs.map((c) => (
              <li
                key={c.name}
                className={cn(
                  "relative grid h-44 content-between rounded-[1.75rem] border bg-card p-5 transition-colors duration-300 hover:border-foreground/20",
                  c.name === shown?.name && "border-foreground/40"
                )}
              >
                <button
                  type="button"
                  aria-pressed={c.name === shown?.name}
                  aria-label={`Show ${c.name}`}
                  onClick={() => setPicked(c.name)}
                  className="absolute inset-0 rounded-[inherit] outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]"
                />
                <div className="grid grid-cols-1 gap-0.5">
                  <h2 className="truncate font-display text-2xl font-semibold tracking-tight">
                    {c.name}
                  </h2>
                  <p className="text-[13px] text-muted-foreground">
                    {`${plural(c.nodes.length, "node")}, ${plural(c.groups.length, "group")}, ${plural(c.rules.length, "rule")}`}
                  </p>
                </div>
                <div className="flex items-center justify-between">
                  <Button
                    variant={c.active ? "lime" : "secondary"}
                    className="relative w-24 disabled:opacity-100"
                    disabled={isPending || c.active}
                    onClick={() =>
                      mutate({
                        path: `${url(c.name)}/use`,
                        done: `Switched to ${c.name}`,
                      })
                    }
                  >
                    {c.active ? "In use" : "Use"}
                  </Button>
                  <span className="relative">
                    <RowMenu
                      label={c.name}
                      items={[
                        { label: "Rename", run: () => setRenaming(c.name) },
                        !c.active && {
                          label: "Delete",
                          run: () => remove(c.name),
                          danger: true,
                        },
                      ]}
                    />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Load>
      {shown && (
        <Panel title={shown.name} flush>
          <ConfigDiagram
            key={shown.name}
            config={shown}
            proxies={shown.active ? proxies : undefined}
          />
        </Panel>
      )}
      <Sheet
        item={reading ? "Running file" : null}
        onClose={() => setReading(false)}
        title={(t) => t}
        wide
      >
        {() => (
          <Load query={file}>
            {(f) => (
              <pre className="font-mono text-xs leading-5 [overflow-wrap:anywhere] whitespace-pre-wrap">
                {f.yaml}
              </pre>
            )}
          </Load>
        )}
      </Sheet>
      {creating && query.data && (
        <NewConfig configs={query.data} onClose={() => setCreating(false)} />
      )}
      <FormDialog
        title="Rename config"
        action="Save"
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
        submit={(data) => ({
          path: url(renaming!),
          method: "PUT",
          body: { name: text(data, "name") },
          done: "Config renamed",
        })}
      >
        <TextField
          label="Name"
          name="name"
          required
          maxLength={60}
          defaultValue={renaming ?? ""}
        />
      </FormDialog>
    </Page>
  )
}

export const Route = createFileRoute("/clash/configs")({
  loader: load([
    queries.configs,
    queries.configFile,
    queries.proxies,
    queries.system,
    queries.devices,
    queries.lines,
    queries.live,
    queries.overview,
  ]),
  component: Configs,
})

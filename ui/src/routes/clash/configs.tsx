import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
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
import { Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Config } from "@/lib/api"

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
  const [creating, setCreating] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const url = (name: string) => `/configs/${encodeURIComponent(name)}`
  const remove = async (name: string) => {
    if (await confirm({ title: `Delete ${name}?`, action: "Delete" }))
      mutate({ path: url(name), method: "DELETE", done: "Config deleted" })
  }
  return (
    <>
      <div className="flex justify-end">
        <Button disabled={!query.data} onClick={() => setCreating(true)}>
          New config
        </Button>
      </div>
      <Load query={query}>
        {(configs) =>
          configs.map((c) => (
            <Panel
              key={c.name}
              title={c.name}
              detail={`${plural(c.nodes.length, "node")}, ${plural(c.groups.length, "group")}, ${plural(c.rules.length, "rule")}`}
              flush
              actions={
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-16"
                    disabled={isPending || c.active}
                    onClick={() =>
                      mutate({
                        path: `${url(c.name)}/use`,
                        done: `Switched to ${c.name}`,
                      })
                    }
                  >
                    {c.active ? "Active" : "Use"}
                  </Button>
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
                </>
              }
            >
              <ConfigDiagram
                config={c}
                proxies={c.active ? proxies : undefined}
              />
            </Panel>
          ))
        }
      </Load>
      <Panel title="Running config" flush>
        <Load query={file}>
          {(f) => (
            <pre className="max-h-[480px] overflow-auto p-6 font-mono text-xs leading-5">
              {f.yaml}
            </pre>
          )}
        </Load>
      </Panel>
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
    </>
  )
}

export const Route = createFileRoute("/clash/configs")({
  loader: load([
    queries.configs,
    queries.configFile,
    queries.proxies,
    queries.system,
    queries.lines,
    queries.live,
    queries.overview,
  ]),
  component: Configs,
})

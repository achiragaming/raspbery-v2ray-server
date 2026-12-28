import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState } from "react"
import { OptionSelect } from "@/components/option-select"
import { Blank, Load, Page, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { queries, useAction, type Setting } from "@/lib/api"
import { useQuery } from "@/lib/query"

type Tree = { [key: string]: Tree | Setting }
type Entry = { path: string; setting: Setting }

/** Set elsewhere in the dashboard, or by it. */
const HIDDEN =
  /^(files|webserver(?!\.api\.(excludeClients|excludeDomains|maxHistory|maxClients|temp))|dns\.(upstreams|listeningMode|hosts|cnameRecords|blocking\.active)|dhcp\.(active|start|end|router|leaseTime|hosts)|misc\.readOnly)/
const SECTIONS: Record<string, string> = {
  dns: "DNS",
  dhcp: "DHCP",
  ntp: "Time",
  resolver: "Client names",
  database: "Database",
  webserver: "Statistics",
  misc: "Other",
  debug: "Debug log",
}

const isSetting = (n: Tree | Setting): n is Setting =>
  typeof (n as Setting).description === "string" && "value" in n

function flatten(tree: Tree, prefix = ""): Entry[] {
  return Object.entries(tree).flatMap(([key, node]) =>
    isSetting(node)
      ? [{ path: prefix + key, setting: node }]
      : flatten(node, `${prefix}${key}.`)
  )
}

const nest = (path: string, value: unknown) =>
  path
    .split(".")
    .reduceRight<unknown>((inner, key) => ({ [key]: inner }), value)

function Control({
  path,
  setting,
  onSave,
}: Entry & { onSave: (value: unknown) => void }) {
  const { value, type, allowed } = setting
  const [draft, setDraft] = useState(
    Array.isArray(value) ? value.join("\n") : String(value ?? "")
  )
  if (typeof value === "boolean")
    return <Switch aria-label={path} checked={value} onCheckedChange={onSave} />
  if (Array.isArray(allowed))
    return (
      <OptionSelect
        label={path}
        className="w-full"
        value={String(value)}
        options={allowed.map((a) => ({
          value: String(a.item),
          label: String(a.item),
        }))}
        onChange={(v) => onSave(typeof value === "number" ? Number(v) : v)}
      />
    )
  const list = Array.isArray(value)
  const saved = list ? value.join("\n") : String(value ?? "")
  const save = () =>
    onSave(
      list
        ? draft
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean)
        : typeof value === "number"
          ? Number(draft)
          : draft
    )
  return (
    <form
      className="grid w-full gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
    >
      {list ? (
        <Textarea
          aria-label={path}
          rows={2}
          className="max-h-48 font-mono text-[13px]"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="One per line"
          spellCheck={false}
        />
      ) : (
        <Input
          aria-label={path}
          type={typeof value === "number" ? "number" : "text"}
          step={type === "double" ? "any" : 1}
          required={typeof value === "number"}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
        />
      )}
      {draft !== saved && (
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setDraft(saved)}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm">
            Save
          </Button>
        </div>
      )}
    </form>
  )
}

function PiholeSettingsPage() {
  const query = useQuery(
    queries.pihole<{ config: Tree }>("config?detailed=true")
  )
  const [section, setSection] = useState("dns")
  const [search, setSearch] = useState("")
  const { mutate } = useAction()
  return (
    <Page
      title="Settings"
      actions={
        <>
          <OptionSelect
            label="Section"
            className="w-40"
            value={section}
            onChange={setSection}
            options={Object.entries(SECTIONS).map(([value, label]) => ({
              value,
              label,
            }))}
            disabled={!!search}
          />
          <Input
            type="search"
            className="w-60"
            placeholder="Search all settings"
            aria-label="Search settings"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </>
      }
    >
      <Panel flush>
        <Load query={query}>
          {(d) => {
            const wanted = search.trim().toLowerCase()
            const entries = flatten(d.config).filter(
              ({ path, setting }) =>
                !HIDDEN.test(path) &&
                (wanted
                  ? `${path} ${setting.description}`
                      .toLowerCase()
                      .includes(wanted)
                  : path.startsWith(`${section}.`))
            )
            if (!entries.length) return <Blank>No settings match</Blank>
            return (
              <ul className="divide-y">
                {entries.map((e) => (
                  <li
                    key={`${e.path}=${JSON.stringify(e.setting.value)}`}
                    className="grid gap-3 px-6 py-4 md:grid-cols-[minmax(0,1fr)_240px] md:gap-8"
                  >
                    <div className="grid content-start gap-1">
                      <span className="font-mono text-[13px]">{e.path}</span>
                      <p
                        className="line-clamp-3 text-[13px] text-muted-foreground"
                        title={e.setting.description}
                      >
                        {e.setting.description}
                      </p>
                    </div>
                    <div className="flex items-start md:justify-end">
                      <Control
                        {...e}
                        onSave={(value) =>
                          mutate({
                            path: "/pihole/config",
                            method: "PATCH",
                            body: { config: nest(e.path, value) },
                            done: "Setting saved",
                          })
                        }
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )
          }}
        </Load>
      </Panel>
    </Page>
  )
}

export const Route = createFileRoute("/pihole/settings")({
  loader: load([queries.pihole("config?detailed=true")]),
  component: PiholeSettingsPage,
})

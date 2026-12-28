import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { text } from "@/components/form"
import { Blank, Load, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { queries, useAction } from "@/lib/api"
import { ago, bytes, count } from "@/lib/format"

type Found = {
  search: {
    domains: { domain: string; type: string; kind: string; enabled: boolean }[]
    gravity: { domain: string; type: string; address: string }[]
  }
}
type System = {
  system: {
    uptime: number
    memory: { ram: { "%used": number; total: number } }
    cpu: { nprocs: number; "%cpu": number }
    ftl: { "%mem": number; "%cpu": number }
  }
}
type Versions = {
  version: Record<
    "core" | "ftl",
    { local: { version: string }; remote: { version: string } }
  >
}

function Search() {
  const [domain, setDomain] = useState("")
  const found = useQuery({
    ...queries.pihole<Found>(
      `search/${encodeURIComponent(domain)}?partial=false&N=50`
    ),
    enabled: !!domain,
  })
  return (
    <Panel title="Search lists" flush>
      <form
        className="flex gap-2 p-6"
        onSubmit={(event) => {
          event.preventDefault()
          setDomain(
            text(new FormData(event.currentTarget), "domain").toLowerCase()
          )
        }}
      >
        <Input
          name="domain"
          aria-label="Domain"
          placeholder="doubleclick.net"
          required
          spellCheck={false}
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>
      {domain && (
        <div className="border-t">
          <Load query={found}>
            {({ search }) => {
              const rows = [
                ...search.domains.map((d) => ({
                  type: d.type,
                  match: d.domain,
                  source: `Your domains, ${d.kind}`,
                })),
                ...search.gravity.map((g) => ({
                  type: g.type,
                  match: g.domain,
                  source: g.address,
                })),
              ]
              if (!rows.length) return <Blank>{domain} is on no list</Blank>
              return (
                <ul className="divide-y">
                  {rows.map((r, i) => (
                    <li key={i} className="grid gap-0.5 px-6 py-3 text-sm">
                      <span>
                        {r.type === "allow" ? "Allowed" : "Blocked"} by{" "}
                        {r.match}
                      </span>
                      <span className="truncate text-[13px] text-muted-foreground">
                        {r.source}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            }}
          </Load>
        </div>
      )}
    </Panel>
  )
}

function Messages() {
  const query = useQuery(
    queries.pihole<{
      messages: { id: number; timestamp: number; plain: string; type: string }[]
    }>("info/messages", 30_000)
  )
  const { mutate } = useAction()
  return (
    <Panel title="Diagnosis" flush>
      <Load query={query}>
        {(d) =>
          d.messages.length === 0 ? (
            <Blank>None</Blank>
          ) : (
            <ul className="divide-y">
              {d.messages.map((m) => (
                <li
                  key={m.id}
                  className="flex items-start gap-4 px-6 py-3 text-sm"
                >
                  <span className="min-w-0 flex-1 break-words">{m.plain}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {ago(m.timestamp)}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      mutate({
                        path: `/pihole/info/messages/${m.id}`,
                        method: "DELETE",
                      })
                    }
                  >
                    Dismiss
                  </Button>
                </li>
              ))}
            </ul>
          )
        }
      </Load>
    </Panel>
  )
}

function Status() {
  const system = useQuery(queries.pihole<System>("info/system", 5000))
  const version = useQuery(queries.pihole<Versions>("info/version"))
  const database = useQuery(
    queries.pihole<{
      size: number
      queries: number
      earliest_timestamp: number
    }>("info/database")
  )
  const s = system.data?.system
  const v = version.data?.version
  const newer =
    v &&
    (v.core.local.version !== v.core.remote.version ||
      v.ftl.local.version !== v.ftl.remote.version)
  const rows: [string, string | undefined][] = [
    [
      "Version",
      v &&
        `${v.core.local.version}, FTL ${v.ftl.local.version}${newer ? " (update available)" : ""}`,
    ],
    [
      "CPU",
      s &&
        `${s.cpu["%cpu"].toFixed(1)}% of ${s.cpu.nprocs} cores, Pi-hole ${s.ftl["%cpu"].toFixed(1)}%`,
    ],
    [
      "Memory",
      s &&
        `${s.memory.ram["%used"].toFixed(0)}% of ${bytes(s.memory.ram.total * 1024)}, Pi-hole ${s.ftl["%mem"].toFixed(1)}%`,
    ],
    [
      "Uptime",
      s &&
        `${Math.floor(s.uptime / 86400)}d ${Math.floor((s.uptime % 86400) / 3600)}h`,
    ],
    [
      "Query database",
      database.data &&
        `${bytes(database.data.size)}, ${count(database.data.queries)} queries`,
    ],
  ]
  return (
    <Panel title="System" flush>
      <dl className="divide-y">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex min-h-12 items-center justify-between gap-4 px-6 py-2 text-sm"
          >
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right tabular-nums">{value ?? "–"}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}

const ACTIONS = [
  {
    path: "restartdns",
    name: "Restart DNS",
    detail: "DNS is unavailable for a few seconds.",
    button: "Restart",
  },
  {
    path: "flush/logs",
    name: "Flush query log",
    detail: "Deletes queries from the last 24 hours.",
    button: "Flush",
  },
  {
    path: "flush/network",
    name: "Flush network table",
    detail: "",
    button: "Flush",
  },
]

function Actions() {
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  return (
    <Panel title="Maintenance" flush>
      <ul className="divide-y">
        {ACTIONS.map((a) => (
          <li
            key={a.path}
            className="flex min-h-16 items-center justify-between gap-4 px-6 py-3 text-sm"
          >
            <div className="grid">
              <span>{a.name}</span>
              {a.detail && (
                <span className="text-[13px] text-muted-foreground">
                  {a.detail}
                </span>
              )}
            </div>
            <Button
              variant="outline"
              disabled={isPending}
              onClick={async () => {
                if (
                  await confirm({
                    title: `${a.name}?`,
                    body: a.detail,
                    action: a.button,
                  })
                )
                  mutate({ path: `/pihole/action/${a.path}`, done: "Done" })
              }}
            >
              {a.button}
            </Button>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function DnsTools() {
  return (
    <>
      <Search />
      <Messages />
      <Status />
      <Actions />
    </>
  )
}

export const Route = createFileRoute("/pihole/tools")({
  loader: load([
    queries.pihole("info/messages"),
    queries.pihole("info/system"),
    queries.pihole("info/version"),
    queries.pihole("info/database"),
  ]),
  component: DnsTools,
})

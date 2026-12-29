import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMemo, useState } from "react"
import { DataTable, type Column } from "@/components/data-table"
import { OptionSelect } from "@/components/option-select"
import { Dot, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { params, queries, useAction, type Lookup } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { clock, count, isBlocked } from "@/lib/format"

const PAGE = 50
const ANY = ""
const STATUS: Record<string, string> = {
  GRAVITY: "Gravity",
  DENYLIST: "Denylist",
  REGEX: "Regex denylist",
  GRAVITY_CNAME: "Gravity (CNAME)",
  DENYLIST_CNAME: "Denylist (CNAME)",
  REGEX_CNAME: "Regex denylist (CNAME)",
  FORWARDED: "Forwarded",
  CACHE: "Cached",
  CACHE_STALE: "Cached (stale)",
  RETRIED: "Retried",
  IN_PROGRESS: "In progress",
  SPECIAL_DOMAIN: "Special domain",
}
type Filters = {
  domain: string
  client_ip: string
  status: string
  type: string
  upstream: string
  reply: string
}
const EMPTY: Filters = {
  domain: "",
  client_ip: "",
  status: "",
  type: "",
  upstream: "",
  reply: "",
}
type Suggestions = {
  suggestions: Record<
    "client_ip" | "status" | "type" | "upstream" | "reply",
    string[]
  >
}

const statusName = (s: string) =>
  STATUS[s] ?? s.toLowerCase().replaceAll("_", " ")
const id = (q: Lookup) => String(q.id)
const WIDTHS = [124, 0, 80, 140, 130, 92, 76]
const DROP = ["reply", "status", "client", "time"]

const search = (filters: Filters, page: number, disk: string) => {
  const domain = filters.domain.trim()
  return params({
    ...filters,
    domain: domain && !domain.includes("*") ? `*${domain}*` : domain,
    length: PAGE,
    start: page * PAGE,
    disk: disk === "disk" || undefined,
  })
}
/** What the page shows when it opens. */
const logQueries = [
  queries.pihole(`queries?${search(EMPTY, 0, "live")}`),
  queries.pihole("queries/suggestions"),
]

function DnsQueries() {
  const [filters, setFilters] = useState(EMPTY)
  const [page, setPage] = useState(0)
  const [disk, setDisk] = useState("live")
  const set = (key: keyof Filters) => (value: string) => {
    setFilters({ ...filters, [key]: value })
    setPage(0)
  }
  const query = useQuery(
    queries.pihole<{ queries: Lookup[]; recordsFiltered: number }>(
      `queries?${search(filters, page, disk)}`,
      page === 0 ? 5000 : undefined
    )
  )
  const suggestions = useQuery(
    queries.pihole<Suggestions>("queries/suggestions")
  )
  const { mutate } = useAction()
  const columns = useMemo<Column<Lookup>[]>(
    () => [
      {
        accessorKey: "time",
        header: "Time",
        cell: ({ row }) => (
          <span className="text-muted-foreground tabular-nums">
            {clock(row.original.time)}
          </span>
        ),
      },
      {
        accessorKey: "domain",
        header: "Domain",
        cell: ({ row: { original: q } }) => (
          <div className="flex items-center gap-3">
            <Dot ok={!isBlocked(q.status)} />
            <span
              className="truncate"
              title={q.cname ? `${q.domain} (${q.cname})` : q.domain}
            >
              {q.domain}
            </span>
          </div>
        ),
      },
      { accessorKey: "type", header: "Type" },
      {
        id: "client",
        header: "Client",
        accessorFn: (q) => q.client.name || q.client.ip,
      },
      {
        id: "status",
        header: "Status",
        accessorFn: (q) => statusName(q.status),
      },
      {
        id: "reply",
        header: "Reply",
        accessorFn: (q) => q.reply.time,
        cell: ({ row: { original: q } }) => (
          <span className="text-muted-foreground tabular-nums">
            {q.reply.time > 0 ? `${(q.reply.time * 1000).toFixed(1)} ms` : "–"}
          </span>
        ),
      },
      {
        id: "menu",
        header: "",
        enableSorting: false,
        cell: ({ row: { original: q } }) => {
          const add = (type: "allow" | "deny") =>
            mutate({
              path: `/pihole/domains/${type}/exact`,
              body: {
                domain: q.domain,
                comment: "Added from the query log",
                groups: [0],
                enabled: true,
              },
              done: `${q.domain} ${type === "allow" ? "allowed" : "blocked"}`,
            })
          return (
            <RowMenu
              label={q.domain}
              items={[
                isBlocked(q.status)
                  ? { label: "Allow", run: () => add("allow") }
                  : { label: "Block", run: () => add("deny") },
              ]}
            />
          )
        },
      },
    ],
    [mutate]
  )
  const pick = (
    key: Exclude<keyof Filters, "domain">,
    label: string,
    name = (v: string) => v
  ) => (
    <OptionSelect
      label={label}
      className="w-36"
      value={filters[key]}
      onChange={set(key)}
      options={[
        { value: ANY, label },
        ...(suggestions.data?.suggestions[key] ?? []).map((v) => ({
          value: v,
          label: name(v),
        })),
      ]}
    />
  )
  const total = query.data?.recordsFiltered ?? 0
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Input
          className="w-full sm:w-56"
          placeholder="Domain"
          aria-label="Domain"
          value={filters.domain}
          onChange={(e) => set("domain")(e.target.value)}
          spellCheck={false}
        />
        {pick("client_ip", "Any client")}
        {pick("status", "Any status", statusName)}
        {pick("type", "Any type")}
        {pick("upstream", "Any upstream")}
        {pick("reply", "Any reply")}
        <OptionSelect
          label="Period"
          className="w-36"
          value={disk}
          onChange={(v) => {
            setDisk(v)
            setPage(0)
          }}
          options={[
            { value: "live", label: "Last 24 hours" },
            { value: "disk", label: "All history" },
          ]}
        />
      </div>
      <Panel
        flush
        footer={
          <>
            <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
              {total
                ? `${count(page * PAGE + 1)}–${count(Math.min(total, (page + 1) * PAGE))} of ${count(total)}`
                : ""}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              Newer
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={(page + 1) * PAGE >= total}
              onClick={() => setPage(page + 1)}
            >
              Older
            </Button>
          </>
        }
      >
        <Load query={query}>
          {(d) => (
            <DataTable
              data={d.queries}
              columns={columns}
              rowId={id}
              widths={WIDTHS}
              drop={DROP}
              empty="No queries match"
            />
          )}
        </Load>
      </Panel>
    </>
  )
}

export const Route = createFileRoute("/pihole/queries")({
  loader: load(logQueries),
  component: DnsQueries,
})

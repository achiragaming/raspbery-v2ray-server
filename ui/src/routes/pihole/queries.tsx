import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMemo, useState } from "react"
import { DataTable, type Column } from "@/components/data-table"
import { OptionSelect } from "@/components/option-select"
import { Labelled } from "@/components/form"
import { FilterIcon } from "@/components/icons"
import { Dot, Load, Page, Panel } from "@/components/panel"
import { Segments } from "@/components/segments"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Facts, Sheet } from "@/components/ui/sheet"
import { params, queries, useAction, type Lookup } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { clock, count, isBlocked } from "@/lib/format"

const PAGE = 50
const ANY = ""
const STATUS: Record<string, string> = {
  GRAVITY: "Blocked by a list",
  DENYLIST: "Blocked by you",
  REGEX: "Blocked by a pattern",
  GRAVITY_CNAME: "Alias blocked by a list",
  DENYLIST_CNAME: "Alias blocked by you",
  REGEX_CNAME: "Alias blocked by a pattern",
  FORWARDED: "Looked up",
  CACHE: "From memory",
  CACHE_STALE: "From memory, old",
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
const WIDTHS = [120, 0, 190]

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
  const [filtering, setFiltering] = useState(false)
  const [open, setOpen] = useState<Lookup | null>(null)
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
      {
        id: "client",
        header: "Device",
        accessorFn: (q) => q.client.name || q.client.ip,
      },
    ],
    []
  )
  const add = (q: Lookup, type: "allow" | "deny") =>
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
  const picked = Object.entries(filters).filter(
    ([key, value]) => key !== "domain" && value
  ).length
  const pick = (
    key: Exclude<keyof Filters, "domain">,
    title: string,
    label: string,
    name = (v: string) => v
  ) => (
    <Labelled label={title}>
      <OptionSelect
        label={label}
        className="w-full"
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
    </Labelled>
  )
  const total = query.data?.recordsFiltered ?? 0
  return (
    <Page
      title="Query log"
      actions={
        <>
          <Segments
            label="Period"
            value={disk}
            onChange={(v) => {
              setDisk(v)
              setPage(0)
            }}
            options={[
              ["live", "24 hours"],
              ["disk", "Everything"],
            ]}
          />
          <Input
            type="search"
            className="w-56"
            placeholder="Domain"
            aria-label="Domain"
            value={filters.domain}
            onChange={(e) => set("domain")(e.target.value)}
            spellCheck={false}
          />
          <Button
            variant={picked ? "lime" : "secondary"}
            onClick={() => setFiltering(true)}
          >
            <FilterIcon />
            {picked ? `${picked} filters` : "Filters"}
          </Button>
        </>
      }
    >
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
              variant="secondary"
              disabled={!page}
              onClick={() => setPage(page - 1)}
            >
              Newer
            </Button>
            <Button
              variant="secondary"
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
              onOpen={setOpen}
              empty="No queries match"
            />
          )}
        </Load>
      </Panel>
      <Sheet
        item={filtering ? "Filters" : null}
        onClose={() => setFiltering(false)}
        title={(t) => t}
        footer={() => (
          <>
            <Button onClick={() => setFiltering(false)}>
              Show {count(total)}
            </Button>
            <Button
              variant="secondary"
              disabled={!picked}
              onClick={() => {
                setFilters({ ...EMPTY, domain: filters.domain })
                setPage(0)
              }}
            >
              Clear
            </Button>
          </>
        )}
      >
        {() => (
          <div className="grid gap-5 pb-1">
            {pick("client_ip", "Device", "Any device")}
            {pick("status", "Answer", "Any answer", statusName)}
            {pick("type", "Record", "Any record")}
            {pick("upstream", "Answered by", "Anyone")}
            {pick("reply", "Reply", "Any reply")}
          </div>
        )}
      </Sheet>
      <Sheet
        item={open}
        onClose={() => setOpen(null)}
        title={(q) => q.domain}
        detail={(q) => (
          <Badge variant={isBlocked(q.status) ? "destructive" : "default"}>
            {statusName(q.status)}
          </Badge>
        )}
        footer={(q) =>
          isBlocked(q.status) ? (
            <Button onClick={() => add(q, "allow")}>Allow this domain</Button>
          ) : (
            <Button variant="destructive" onClick={() => add(q, "deny")}>
              Block this domain
            </Button>
          )
        }
      >
        {(q) => (
          <Facts
            rows={[
              ["When", clock(q.time)],
              ["Device", q.client.name || q.client.ip],
              !!q.client.name && ["Address", q.client.ip],
              ["Record", q.type],
              !!q.cname && ["Blocked because of", q.cname],
              ["Answered by", q.upstream || "Pi-hole"],
              ["Reply", q.reply.type],
              [
                "Took",
                q.reply.time > 0
                  ? `${(q.reply.time * 1000).toFixed(1)} ms`
                  : "–",
              ],
            ]}
          />
        )}
      </Sheet>
    </Page>
  )
}

export const Route = createFileRoute("/pihole/queries")({
  loader: load(logQueries),
  component: DnsQueries,
})

import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMemo, useState } from "react"
import { useConfirm } from "@/components/confirm"
import { DataTable, type Column } from "@/components/data-table"
import { Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { queries, useAction, type Connection } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { ago, bytes, pathName } from "@/lib/format"
import { useSiteRule } from "@/lib/site-rule"

const id = (c: Connection) => c.id
const WIDTHS = [0, 120, 140, 150, 84, 84, 92, 76]
const DROP = ["start", "rule", "up", "down", "path", "device"]

function Connections() {
  const query = useQuery(queries.connections)
  const [search, setSearch] = useState("")
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const siteRule = useSiteRule()
  const columns = useMemo<Column<Connection>[]>(
    () => [
      {
        id: "host",
        header: "Destination",
        accessorFn: (c) => `${c.host ?? c.ip}:${c.port}`,
        cell: ({ row: { original: c } }) => (
          <div className="truncate" title={`${c.host ?? c.ip}:${c.port}`}>
            {c.host ?? c.ip}
            <span className="text-muted-foreground">:{c.port}</span>
          </div>
        ),
      },
      {
        id: "device",
        header: "Device",
        accessorFn: (c) => c.device ?? c.source,
      },
      {
        id: "path",
        header: "Route",
        accessorFn: (c) => pathName(c.path),
      },
      {
        id: "rule",
        header: "Rule",
        accessorFn: (c) => `${c.rule} ${c.value}`,
        cell: ({ row: { original: c } }) => (
          <div
            className="truncate text-muted-foreground"
            title={`${c.rule} ${c.value}`}
          >
            {c.rule === "Match" ? "Default" : `${c.rule} ${c.value}`}
          </div>
        ),
      },
      {
        accessorKey: "down",
        header: "Down",
        cell: ({ row }) => (
          <span className="tabular-nums">{bytes(row.original.down)}</span>
        ),
      },
      {
        accessorKey: "up",
        header: "Up",
        cell: ({ row }) => (
          <span className="tabular-nums">{bytes(row.original.up)}</span>
        ),
      },
      {
        accessorKey: "start",
        header: "Opened",
        cell: ({ row }) => (
          <span className="text-muted-foreground">
            {ago(Date.parse(row.original.start) / 1000)}
          </span>
        ),
      },
      {
        id: "menu",
        header: "",
        enableSorting: false,
        cell: ({ row: { original: c } }) => (
          <RowMenu
            label={c.host ?? c.ip}
            items={[
              ...siteRule(c.host ?? c.ip),
              {
                label: "Close connection",
                run: () =>
                  mutate({ path: `/connections/${c.id}`, method: "DELETE" }),
              },
            ]}
          />
        ),
      },
    ],
    [mutate, siteRule]
  )
  const closeAll = async () => {
    if (
      await confirm({
        title: "Close every connection?",
        body: "Apps reconnect on their own. Downloads in progress may stop.",
        action: "Close all",
      })
    )
      mutate({ path: "/connections", method: "DELETE" })
  }
  return (
    <Panel
      title="Connections"
      flush
      actions={
        <>
          <Input
            className="w-48"
            placeholder="Filter"
            aria-label="Filter connections"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={isPending || !query.data?.connections.length}
            onClick={closeAll}
          >
            Close all
          </Button>
        </>
      }
    >
      <Load query={query}>
        {(d) => (
          <DataTable
            data={d.connections}
            columns={columns}
            search={search}
            rowId={id}
            widths={WIDTHS}
            drop={DROP}
            empty="No open connections"
          />
        )}
      </Load>
    </Panel>
  )
}

export const Route = createFileRoute("/clash/connections")({
  loader: load([queries.connections, queries.routing]),
  component: Connections,
})

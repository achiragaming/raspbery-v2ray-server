import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMemo, useState } from "react"
import { useConfirm } from "@/components/confirm"
import { DataTable, type Column } from "@/components/data-table"
import { Load, Page, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Facts, Sheet } from "@/components/ui/sheet"
import { queries, useAction, type Connection } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { ago, bytes, pathName } from "@/lib/format"
import { useSiteRule } from "@/lib/site-rule"

const id = (c: Connection) => c.id
const WIDTHS = [0, 180, 180, 110]

function Connections() {
  const query = useQuery(queries.connections)
  const [search, setSearch] = useState("")
  const [open, setOpen] = useState<Connection | null>(null)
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
        id: "size",
        header: "Data",
        accessorFn: (c) => c.down + c.up,
        cell: ({ row: { original: c } }) => (
          <span className="tabular-nums">{bytes(c.down + c.up)}</span>
        ),
      },
    ],
    []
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
  const all = query.data?.connections
  // Its figures go on while it is looked at.
  const shown = open && (all?.find((c) => c.id === open.id) ?? open)
  return (
    <Page
      title="Connections"
      actions={
        <>
          <Input
            type="search"
            className="w-56"
            placeholder="Site, device or route"
            aria-label="Find a connection"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Button
            variant="destructive"
            disabled={isPending || !all?.length}
            onClick={closeAll}
          >
            Close all
          </Button>
        </>
      }
    >
      <Panel flush>
        <Load query={query}>
          {(d) => (
            <DataTable
              data={d.connections}
              columns={columns}
              search={search}
              rowId={id}
              widths={WIDTHS}
              empty="No open connections"
              onOpen={setOpen}
            />
          )}
        </Load>
      </Panel>
      <Sheet
        item={shown}
        onClose={() => setOpen(null)}
        title={(c) => c.host ?? c.ip}
        detail={(c) => c.device ?? c.source}
        footer={(c) => (
          <>
            {siteRule(c.host ?? c.ip).map((item) => (
              <Button
                key={item.label}
                variant="secondary"
                disabled={item.disabled}
                onClick={item.run}
              >
                {item.label}
              </Button>
            ))}
            <Button
              variant="destructive"
              onClick={() => {
                mutate({ path: `/connections/${c.id}`, method: "DELETE" })
                setOpen(null)
              }}
            >
              Close connection
            </Button>
          </>
        )}
      >
        {(c) => (
          <Facts
            rows={[
              ["Route", pathName(c.path)],
              ["Rule", c.rule === "Match" ? "Default" : `${c.rule} ${c.value}`],
              ["Download", bytes(c.down)],
              ["Upload", bytes(c.up)],
              ["Address", `${c.ip || c.host}:${c.port}`],
              ["Kind", c.network.toUpperCase()],
              ["From", c.source],
              ["Opened", ago(Date.parse(c.start) / 1000)],
            ]}
          />
        )}
      </Sheet>
    </Page>
  )
}

export const Route = createFileRoute("/clash/connections")({
  loader: load([queries.connections, queries.routing]),
  component: Connections,
})

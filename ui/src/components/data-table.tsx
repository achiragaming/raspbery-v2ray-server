import { Fragment, useCallback, useState } from "react"
import { ArrowDownIcon, ArrowUpIcon } from "@/components/icons"
import {
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  filterFns,
  globalFilteringFeature,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from "@tanstack/react-table"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Blank } from "@/components/panel"

export const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns,
  filterFns,
})
/** What the column that takes the rest needs to stay readable. */
const READABLE = 200

export type Column<T extends RowData> = ColumnDef<typeof features, T>

export function DataTable<T extends RowData>({
  data,
  columns,
  search = "",
  empty,
  rowId,
  widths,
  drop,
}: {
  data: T[]
  columns: Column<T>[]
  search?: string
  empty: string
  rowId: (row: T) => string
  /** In pixels by column. 0 takes what is left. Fixed, so that new data can't move the columns. */
  widths: number[]
  /** Columns that move under their row when there is no room for them, the first one first. */
  drop: string[]
}) {
  const table = useTable({
    features,
    data,
    columns,
    getRowId: rowId,
    state: { globalFilter: search },
    globalFilterFn: "includesString",
  })
  const [room, setRoom] = useState(Infinity)
  const measure = useCallback((box: HTMLDivElement | null) => {
    if (!box) return
    setRoom(box.clientWidth)
    const observer = new ResizeObserver(() => setRoom(box.clientWidth))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const ids = table.getAllLeafColumns().map((c) => c.id)
  const under = new Set<string>()
  const needed = () =>
    widths.reduce((a, w, i) => a + (under.has(ids[i]) ? 0 : w || READABLE), 0)
  for (const id of drop) if (needed() > room) under.add(id)
  const rows = table.getRowModel().rows
  if (!rows.length) return <Blank>{search ? "No matches" : empty}</Blank>
  return (
    <div ref={measure}>
      <Table className="table-fixed [&_td]:h-12 [&_td]:overflow-hidden [&_td]:px-3 [&_td]:text-ellipsis [&_td:first-child]:pl-6 [&_td:last-child]:pr-6 [&_th]:px-3 [&_th]:text-[13px] [&_th]:font-normal [&_th]:text-muted-foreground [&_th:first-child]:pl-6 [&_th:last-child]:pr-6">
        <colgroup>
          {widths.map(
            (w, i) =>
              !under.has(ids[i]) && (
                <col key={ids[i]} style={w ? { width: w } : undefined} />
              )
          )}
        </colgroup>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => {
                if (under.has(header.column.id)) return null
                const sorted = header.column.getIsSorted()
                return (
                  <TableHead
                    key={header.id}
                    aria-sort={
                      sorted
                        ? sorted === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    {header.column.getCanSort() ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 hover:text-foreground"
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        <table.FlexRender header={header} />
                        {sorted === "asc" && <ArrowUpIcon className="size-3" />}
                        {sorted === "desc" && (
                          <ArrowDownIcon className="size-3" />
                        )}
                      </button>
                    ) : (
                      <table.FlexRender header={header} />
                    )}
                  </TableHead>
                )
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <Fragment key={row.id}>
              <TableRow className={under.size ? "border-b-0" : undefined}>
                {row.getAllCells().map(
                  (cell) =>
                    !under.has(cell.column.id) && (
                      <TableCell key={cell.id}>
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    )
                )}
              </TableRow>
              {under.size > 0 && (
                <TableRow>
                  <TableCell
                    colSpan={ids.length - under.size}
                    className="whitespace-normal"
                  >
                    <dl className="flex flex-wrap gap-x-6 gap-y-2 pb-3">
                      {row.getAllCells().map(
                        (cell) =>
                          under.has(cell.column.id) && (
                            <div key={cell.id} className="grid min-w-0 gap-0.5">
                              <dt className="text-[13px] text-muted-foreground">
                                {String(cell.column.columnDef.header)}
                              </dt>
                              <dd className="min-w-0 truncate">
                                <table.FlexRender cell={cell} />
                              </dd>
                            </div>
                          )
                      )}
                    </dl>
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

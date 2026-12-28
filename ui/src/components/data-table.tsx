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
import { cn } from "@/lib/utils"

export const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns,
  filterFns,
})
export type Column<T extends RowData> = ColumnDef<typeof features, T>

export function DataTable<T extends RowData>({
  data,
  columns,
  search = "",
  empty,
  rowId,
  widths,
  onOpen,
}: {
  data: T[]
  columns: Column<T>[]
  search?: string
  empty: string
  rowId: (row: T) => string
  /** In pixels by column. 0 takes what is left. Fixed, so that new data can't move the columns. */
  widths: number[]
  /** Shows the rest about a row. Whatever else can be clicked in it stays that. */
  onOpen?: (row: T) => void
}) {
  const table = useTable({
    features,
    data,
    columns,
    getRowId: rowId,
    state: { globalFilter: search },
    globalFilterFn: "includesString",
  })
  const rows = table.getRowModel().rows
  if (!rows.length) return <Blank>{search ? "No matches" : empty}</Blank>
  return (
    <Table
      style={{ minWidth: widths.reduce((a, b) => a + (b || 220), 0) }}
      className="table-fixed [&_td]:h-14 [&_td]:overflow-hidden [&_td]:px-3 [&_td]:text-ellipsis [&_td:first-child]:pl-6 [&_td:last-child]:pr-6 [&_th]:px-3 [&_th]:text-[13px] [&_th]:font-normal [&_th]:text-muted-foreground [&_th:first-child]:pl-6 [&_th:last-child]:pr-6"
    >
      <colgroup>
        {widths.map((w, i) => (
          <col key={i} style={w ? { width: w } : undefined} />
        ))}
      </colgroup>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id}>
            {group.headers.map((header) => {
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
                      className="inline-flex items-center gap-1 rounded-full transition-colors outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline"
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
          <TableRow
            key={row.id}
            tabIndex={onOpen && 0}
            className={cn(
              onOpen &&
                "cursor-pointer outline-none focus-visible:bg-foreground/5"
            )}
            onClick={(event) => {
              const own = (event.target as Element).closest(
                "a, button, input, label, [role=menuitem], [role=option], [role=switch]"
              )
              // Menus and dialogs of a row are elsewhere on the page.
              if (own || !event.currentTarget.contains(event.target as Element))
                return
              onOpen?.(row.original)
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && event.target === event.currentTarget)
                onOpen?.(row.original)
            }}
          >
            {row.getAllCells().map((cell) => (
              <TableCell key={cell.id}>
                <table.FlexRender cell={cell} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

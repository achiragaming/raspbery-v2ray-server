import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { MiniArea } from "@/components/charts"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { EthernetIcon, PlusIcon, SearchIcon } from "@/components/icons"
import { OptionSelect } from "@/components/option-select"
import { Load, Panel, surface } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Segments } from "@/components/segments"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  api,
  queries,
  useAction,
  type Card,
  type InternetLine,
  type Lines,
} from "@/lib/api"
import { mbps, recent } from "@/lib/format"
import { cn } from "@/lib/utils"

const cardLabel = (c: Card) =>
  [
    c.name,
    c.cable
      ? c.speed
        ? c.speed >= 1000
          ? `${c.speed / 1000} Gbps`
          : `${c.speed} Mbps`
        : "connected"
      : "no cable",
  ].join(", ")

const extra = (all: Lines) =>
  all.lines
    .filter((l) => l.card)
    .map(({ name, card, address, router }) => ({ name, card, address, router }))

function LineDialog({
  all,
  line,
  onClose,
}: {
  all: Lines
  line?: InternetLine
  onClose: () => void
}) {
  const cards = useQuery({ ...queries.cards, staleTime: 0 })
  const taken = new Set(
    all.lines.filter((l) => l.name !== line?.name).map((l) => l.card)
  )
  const free = (cards.data ?? []).filter((c) => !c.main && !taken.has(c.name))
  const [picked, setPicked] = useState(line?.card ?? "")
  const card =
    picked || (free.find((c) => c.cable)?.name ?? free[0]?.name ?? "")
  const [found, setFound] = useState({
    router: line?.router ?? "",
    address: line?.address ?? "",
  })
  const detect = useMutation({
    mutationFn: () =>
      api<{ router: string; address: string }>(`/cards/${card}`, "POST"),
    onSuccess: setFound,
    onError: (e) => toast.error(e.message),
  })
  return (
    <FormDialog
      title={line ? `Edit ${line.name}` : "Add internet line"}
      action={line ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const next = {
          name: text(data, "name"),
          card,
          address: found.address.trim(),
          router: found.router.trim(),
        }
        const lines = extra(all)
        return {
          path: "/lines",
          method: "PUT",
          body: {
            backup: all.backup,
            lines: line
              ? lines.map((l) => (l.name === line.name ? next : l))
              : [...lines, next],
          },
          done: line ? "Line saved" : "Line added",
        }
      }}
    >
      <Labelled label="Network card">
        {cards.isPending ? (
          <Skeleton className="h-9 w-full rounded-full" />
        ) : free.length || line ? (
          <OptionSelect
            label="Network card"
            className="w-full"
            value={card}
            onChange={setPicked}
            options={
              free.length
                ? free.map((c) => ({ value: c.name, label: cardLabel(c) }))
                : [{ value: card, label: card }]
            }
          />
        ) : (
          <p className="flex h-9 items-center text-sm text-muted-foreground">
            {cards.error?.message ?? "No free network card in this machine"}
          </p>
        )}
      </Labelled>
      <TextField
        label="Name"
        name="name"
        required
        maxLength={20}
        defaultValue={line?.name ?? "Second"}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Router"
          name="router"
          required
          placeholder="192.168.1.1"
          value={found.router}
          onChange={(e) => setFound({ ...found, router: e.target.value })}
        />
        <TextField
          label="Address for Clash"
          name="address"
          required
          placeholder="192.168.1.250/24"
          value={found.address}
          onChange={(e) => setFound({ ...found, address: e.target.value })}
        />
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={!card || detect.isPending}
        onClick={() => detect.mutate()}
      >
        <SearchIcon />
        {detect.isPending ? "Looking for the router" : "Find router"}
      </Button>
      <p className="text-[13px] text-muted-foreground">
        Each router needs its own address range, such as 192.168.1.x next to{" "}
        {all.lines[0].router.replace(/\d+$/, "x")}.
      </p>
    </FormDialog>
  )
}

function LineCard({
  line,
  role,
  samples,
  onEdit,
  onRemove,
}: {
  line: InternetLine
  role: string
  samples: [number, number, number][]
  onEdit?: () => void
  onRemove?: () => void
}) {
  const [down, up] = recent(samples)
  const ok = line.error ? false : line.delay ? true : null
  return (
    <section className={surface}>
      <div className="flex items-start gap-4 px-6 pt-6">
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-xl border bg-background",
            ok === false && "border-destructive/50 text-destructive"
          )}
        >
          <EthernetIcon className="size-5" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex items-center gap-2">
            <h2 className="truncate font-medium">{line.name}</h2>
            <Badge variant="secondary">{role}</Badge>
          </span>
          <span className="truncate text-[13px] text-muted-foreground tabular-nums">
            {[line.card, line.router].filter(Boolean).join(", ")}
          </span>
        </div>
        {onEdit && onRemove && (
          <RowMenu
            label={line.name}
            items={[
              { label: "Edit", run: onEdit },
              { label: "Remove", run: onRemove, danger: true },
            ]}
          />
        )}
      </div>
      <dl className="grid grid-cols-3 gap-4 px-6 pt-6 pb-4 tabular-nums">
        {[
          ["Download", `${mbps(down).toFixed(1)} Mbps`],
          ["Upload", `${mbps(up).toFixed(1)} Mbps`],
          ["Latency", line.delay ? `${line.delay} ms` : "–"],
        ].map(([name, value]) => (
          <div key={name} className="grid gap-1">
            <dt className="text-[13px] text-muted-foreground">{name}</dt>
            <dd className="text-lg font-semibold tracking-tight">{value}</dd>
          </div>
        ))}
      </dl>
      {line.error && (
        <p className="px-6 pb-4 text-sm text-destructive">{line.error}</p>
      )}
      <MiniArea
        label={`Traffic on ${line.name}`}
        className="mt-auto h-20 w-full"
        values={samples.map((s) => s[1] + s[2])}
      />
    </section>
  )
}

function LinesPage() {
  const query = useQuery(queries.lines)
  const live = useQuery(queries.live).data
  const cards = useQuery({ ...queries.cards, staleTime: Infinity }).data
  const main = cards?.find((c) => c.main)
  const [editing, setEditing] = useState<InternetLine | "new" | null>(null)
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const save = (all: Lines, change: object, done: string) =>
    mutate({
      path: "/lines",
      method: "PUT",
      body: { backup: all.backup, lines: extra(all), ...change },
      done,
    })
  return (
    <Load query={query}>
      {(all) => (
        <>
          <div className="flex min-h-9 flex-wrap items-center gap-2">
            <h2 className="mr-auto text-lg font-semibold tracking-tight">
              Internet lines
            </h2>
            {all.lines.length > 1 && (
              <Segments
                label="Use"
                value={all.backup ? "backup" : "balance"}
                onChange={(v) =>
                  !isPending &&
                  save(all, { backup: v === "backup" }, "Lines saved")
                }
                options={[
                  ["balance", "Use all at once"],
                  ["backup", "Others as backup"],
                ]}
              />
            )}
            <Button onClick={() => setEditing("new")}>
              <PlusIcon />
              Add line
            </Button>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            {all.lines.map((l, i) => (
              <LineCard
                key={l.name}
                line={i ? l : { ...l, card: main?.name }}
                role={i === 0 ? "Main" : all.backup ? "Backup" : "Shared"}
                samples={live?.lines[l.name] ?? []}
                onEdit={i ? () => setEditing(l) : undefined}
                onRemove={
                  i
                    ? async () => {
                        if (
                          await confirm({
                            title: `Remove ${l.name}?`,
                            action: "Remove",
                          })
                        )
                          save(
                            all,
                            {
                              lines: extra(all).filter(
                                (o) => o.name !== l.name
                              ),
                            },
                            "Line removed"
                          )
                      }
                    : undefined
                }
              />
            ))}
            {all.lines.length === 1 && (
              <button
                type="button"
                onClick={() => setEditing("new")}
                className="grid min-h-56 place-content-center justify-items-center gap-3 rounded-2xl border border-dashed text-sm text-muted-foreground transition-colors outline-none hover:border-ring hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <EthernetIcon className="size-6" />
                Add a second network card
              </button>
            )}
          </div>
          {all.lines.length > 1 && (
            <Panel title="How it is shared">
              <p className="text-sm text-muted-foreground">
                {all.backup
                  ? "Everything uses the main line. The next one takes over when it fails."
                  : "Every new connection takes the next line. One download uses one line, so several at once go faster, a single one does not."}
              </p>
            </Panel>
          )}
          {editing && (
            <LineDialog
              all={all}
              line={editing === "new" ? undefined : editing}
              onClose={() => setEditing(null)}
            />
          )}
        </>
      )}
    </Load>
  )
}

export const Route = createFileRoute("/common/lines")({
  loader: load([queries.lines, queries.live]),
  component: LinesPage,
})

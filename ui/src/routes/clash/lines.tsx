import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMutation } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Choices } from "@/components/choices"
import { MiniArea } from "@/components/charts"
import { useConfirm } from "@/components/confirm"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import {
  EthernetIcon,
  MinusIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  ShareIcon,
  ShieldIcon,
  ZapIcon,
  type Icon,
} from "@/components/icons"
import { OptionSelect } from "@/components/option-select"
import { Load, Panel, surface } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  api,
  queries,
  useAction,
  type Card,
  type InternetLine,
  type LineMode,
  type Lines,
} from "@/lib/api"
import { useQuery } from "@/lib/query"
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

/** What is saved now, to change a part of it. */
const saved = (all: Lines) => ({
  mode: all.mode,
  first: all.first,
  shares: Object.fromEntries(all.lines.map((l) => [l.name, l.share])),
  lines: extra(all),
})

const isShared = (mode: LineMode) => mode === "balance" || mode === "sticky"

const percent = (all: Lines, line: InternetLine) =>
  Math.round(
    (100 * line.share) / all.lines.reduce((sum, l) => sum + l.share, 0)
  )

const MODES: { value: LineMode; icon: Icon; title: string; text: string }[] = [
  {
    value: "balance",
    icon: ShareIcon,
    title: "Share the load",
    text: "Connections are spread over all lines. Best for many devices or downloads.",
  },
  {
    value: "sticky",
    icon: PinIcon,
    title: "Share, one line per site",
    text: "Also spread, but a device stays on one line for each site. Best for games and calls.",
  },
  {
    value: "fastest",
    icon: ZapIcon,
    title: "Fastest line",
    text: "Everything uses the line with the lowest ping.",
  },
  {
    value: "backup",
    icon: ShieldIcon,
    title: "Backup",
    text: "One line does everything. The others take over when it fails.",
  },
]

function LineUse({
  all,
  busy,
  save,
}: {
  all: Lines
  busy: boolean
  save: (change: object, done: string) => void
}) {
  const share = (line: InternetLine, by: number) =>
    save(
      { shares: { ...saved(all).shares, [line.name]: line.share + by } },
      "Shares saved"
    )
  return (
    <Panel
      title="How the lines are used"
      detail={
        all.lines.length === 1 && (
          <Badge variant="secondary">Starts with a second line</Badge>
        )
      }
    >
      <Choices
        label="How the lines are used"
        value={all.mode}
        options={MODES}
        disabled={busy}
        onChange={(mode) =>
          save({ mode }, `${MODES.find((m) => m.value === mode)!.title} is on`)
        }
      />
      {all.lines.length > 1 && all.mode === "backup" && (
        <div className="flex min-h-8 items-center justify-between gap-4 pt-5">
          <span className="text-sm">Line to use first</span>
          <OptionSelect
            label="Line to use first"
            className="w-40"
            value={all.first}
            onChange={(first) => save({ first }, `${first} is used first`)}
            options={all.lines.map((l) => ({ value: l.name, label: l.name }))}
          />
        </div>
      )}
      {all.lines.length > 1 && isShared(all.mode) && (
        <ul className="grid gap-3 pt-5">
          {all.lines.map((l) => (
            <li key={l.name} className="flex items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{l.name}</span>
              <span className="text-muted-foreground tabular-nums">
                {percent(all, l)}% of connections
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={`Fewer on ${l.name}`}
                disabled={busy || l.share <= 1}
                onClick={() => share(l, -1)}
              >
                <MinusIcon />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={`More on ${l.name}`}
                disabled={busy || l.share >= 10}
                onClick={() => share(l, 1)}
              >
                <PlusIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}

/** How big the network is comes from its router. Nobody has to know what the /24 behind an address means. */
function split(line?: { router?: string; address?: string }) {
  const [address = "", size = "24"] = line?.address?.split("/") ?? []
  return { router: line?.router ?? "", address, size }
}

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
  const [found, setFound] = useState(() => split(line))
  const detect = useMutation({
    mutationFn: () =>
      api<{ router: string; address: string }>(`/cards/${card}`, "POST"),
    onSuccess: (there) => setFound(split(there)),
    onError: (e) => toast.error(e.message),
  })
  const { mutate: find } = detect
  const plugged = !line && free.some((c) => c.name === card && c.cable)
  useEffect(() => {
    if (plugged) find()
  }, [plugged, card, find])
  return (
    <FormDialog
      title={line ? `Edit ${line.name}` : "Add internet line"}
      action={line ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const [address, size = found.size] = found.address.trim().split("/")
        const next = {
          name: text(data, "name"),
          card,
          address: `${address}/${size}`,
          router: found.router.trim(),
        }
        const { mode, first, shares, lines } = saved(all)
        return {
          path: "/lines",
          method: "PUT",
          body: {
            mode,
            first: first === line?.name ? next.name : first,
            shares: { ...shares, [next.name]: line?.share ?? 1 },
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
          <div className="h-8 w-full animate-pulse rounded-full bg-muted" />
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
          label="Clash's address there"
          name="address"
          required
          placeholder="192.168.1.250"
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
        Clash needs a free address on every router it uses. On the main one it
        has {all.lines[0].address}. The routers can&apos;t share an address
        range, so this one can&apos;t be{" "}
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
  role?: string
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
            {role && <Badge variant="secondary">{role}</Badge>}
          </span>
          <span className="truncate text-[13px] text-muted-foreground tabular-nums">
            {[
              line.card,
              `Router ${line.router}`,
              line.address && `Clash ${line.address.split("/")[0]}`,
            ]
              .filter(Boolean)
              .join(", ")}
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
          ["Ping", line.delay ? `${line.delay} ms` : "–"],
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
      body: { ...saved(all), ...change },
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
                role={
                  all.lines.length === 1
                    ? undefined
                    : isShared(all.mode)
                      ? `${percent(all, l)}%`
                      : l.used
                        ? "In use"
                        : "Standby"
                }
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
          <LineUse
            all={all}
            busy={isPending}
            save={(change, done) => save(all, change, done)}
          />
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

export const Route = createFileRoute("/clash/lines")({
  loader: load([queries.lines, queries.live]),
  component: LinesPage,
})

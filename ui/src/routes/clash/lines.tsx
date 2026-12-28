import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState } from "react"
import { Choices } from "@/components/choices"
import { MiniArea } from "@/components/charts"
import { useConfirm } from "@/components/confirm"
import {
  EthernetIcon,
  MinusIcon,
  PinIcon,
  PlusIcon,
  ShareIcon,
  ShieldIcon,
  ZapIcon,
  type Icon,
} from "@/components/icons"
import { LineDialog } from "@/components/line-dialog"
import { OptionSelect } from "@/components/option-select"
import { Load, Page, Panel, Round, surface } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  queries,
  useAction,
  type ExtraLine,
  type InternetLine,
  type LineMode,
  type Lines,
} from "@/lib/api"
import { useQuery } from "@/lib/query"
import { mbps, recent } from "@/lib/format"
import { cn } from "@/lib/utils"

const extra = (all: Lines): ExtraLine[] =>
  all.lines
    .filter((l) => l.card)
    .map(({ name, card = "", address = "", router }) => ({
      name,
      card,
      address,
      router,
    }))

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
        <div className="flex min-h-10 items-center justify-between gap-4 pt-5">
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
                variant="secondary"
                size="icon-sm"
                aria-label={`Fewer on ${l.name}`}
                disabled={busy || l.share <= 1}
                onClick={() => share(l, -1)}
              >
                <MinusIcon />
              </Button>
              <Button
                variant="secondary"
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

/** Add a line, or put it in the place of the one that was edited. */
function saveLine(all: Lines, next: ExtraLine, old: InternetLine | "new") {
  const { mode, first, shares, lines } = saved(all)
  const line = old === "new" ? undefined : old
  return {
    path: "/lines",
    method: "PUT" as const,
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
        <Round
          icon={EthernetIcon}
          on={!!ok}
          className={cn(ok === false && "bg-destructive/12 text-destructive")}
        />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <span className="flex items-center gap-2">
            <h2 className="truncate font-display text-xl font-semibold tracking-tight">
              {line.name}
            </h2>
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
          ["Download", mbps(down).toFixed(1), "Mbps"],
          ["Upload", mbps(up).toFixed(1), "Mbps"],
          ["Ping", line.delay || "–", line.delay && "ms"],
        ].map(([name, value, unit]) => (
          <div key={name} className="grid gap-1">
            <dt className="text-[13px] text-muted-foreground">{name}</dt>
            <dd className="font-display text-2xl font-semibold tracking-tight whitespace-nowrap">
              {value}{" "}
              <span className="font-sans text-xs font-normal tracking-normal text-muted-foreground">
                {unit}
              </span>
            </dd>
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
    <Page
      title="Internet lines"
      actions={
        <Button disabled={!query.data} onClick={() => setEditing("new")}>
          <PlusIcon />
          Add line
        </Button>
      }
    >
      <Load query={query}>
        {(all) => (
          <>
            <div className="grid gap-3 lg:grid-cols-2">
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
                  className="grid min-h-56 place-content-center justify-items-center gap-3 rounded-[1.75rem] border border-dashed border-input text-sm text-muted-foreground transition-colors duration-300 outline-none hover:bg-foreground/[0.03] hover:text-foreground focus-visible:border-ring"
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
                lines={extra(all)}
                main={all.lines[0]}
                line={
                  editing === "new"
                    ? undefined
                    : extra(all).find((l) => l.name === editing.name)
                }
                save={(next) => saveLine(all, next, editing)}
                onClose={() => setEditing(null)}
              />
            )}
          </>
        )}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/clash/lines")({
  loader: load([queries.lines, queries.live]),
  component: LinesPage,
})

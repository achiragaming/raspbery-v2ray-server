import type { UseQueryResult } from "@tanstack/react-query"
import { ArrowDownIcon, CopyIcon, DownloadIcon } from "@/components/icons"
import {
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { Blank, Dot, Load, surface } from "@/components/panel"
import { Segments } from "@/components/segments"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { copy } from "@/lib/copy"
import { clock, count } from "@/lib/format"
import type { Line, Tone } from "@/lib/logs"
import { cn } from "@/lib/utils"

const TONES: Record<Tone, string> = {
  plain: "bg-muted text-muted-foreground",
  warning: "bg-warning/15 text-warning",
  error: "bg-destructive/15 text-destructive",
}
const asText = (l: Line) =>
  [new Date(l.time * 1000).toISOString(), l.tag, l.who, l.text, l.end]
    .filter(Boolean)
    .join("  ")

function Marked({ text, search }: { text: string; search: string }) {
  const at = search ? text.toLowerCase().indexOf(search) : -1
  if (at < 0) return text
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-[4px] bg-lime text-lime-foreground">
        {text.slice(at, at + search.length)}
      </mark>
      {text.slice(at + search.length)}
    </>
  )
}

const Row = memo(function Row({
  line: l,
  search,
  onPick,
}: {
  line: Line
  search: string
  onPick: (text: string) => void
}) {
  const pick = (text: string, className: string) => (
    <button
      type="button"
      className={cn(
        "min-w-0 text-left outline-none hover:underline focus-visible:underline",
        className
      )}
      onClick={() => onPick(text)}
    >
      <Marked text={text} search={search} />
    </button>
  )
  return (
    <li className="flex min-h-8 items-start gap-x-3 px-6 py-1.5 text-[13px] leading-5 [contain-intrinsic-height:32px] [content-visibility:auto] hover:bg-muted/40 max-sm:flex-wrap max-sm:gap-y-0.5 max-sm:border-b max-sm:px-4 max-sm:py-2.5 max-sm:[contain-intrinsic-height:63px]">
      <time className="w-22 shrink-0 text-muted-foreground tabular-nums">
        {clock(l.time)}
      </time>
      <span
        className={cn(
          "w-20 shrink-0 rounded-full text-center text-xs leading-5",
          TONES[l.tone]
        )}
      >
        {l.tag}
      </span>
      {l.who !== undefined &&
        pick(
          l.who,
          "w-32 shrink-0 truncate text-muted-foreground max-sm:w-auto max-sm:flex-1"
        )}
      <span className="min-w-0 flex-1 break-words max-sm:order-last max-sm:basis-full">
        {l.who !== undefined || l.end !== undefined ? (
          pick(l.text, "break-all")
        ) : (
          <Marked text={l.text} search={search} />
        )}
      </span>
      {l.end !== undefined && (
        <span className="flex max-w-60 shrink-0 text-muted-foreground max-sm:hidden">
          {pick(l.end, "truncate")}
        </span>
      )}
    </li>
  )
})

export type LogFilter = [name: string, keep: (line: Line) => boolean]

/** Follows the newest line. Scrolling up holds everything still until you come back down. */
export function LogView<T>({
  query,
  lines: read,
  filters,
  source,
  file,
}: {
  query: UseQueryResult<T>
  lines: (data: T) => Line[]
  filters: LogFilter[]
  source?: ReactNode
  file: string
}) {
  const latest = useMemo(
    () => (query.data === undefined ? [] : read(query.data)),
    [query.data, read]
  )
  const [held, setHeld] = useState<Line[] | null>(null)
  const [text, setText] = useState("")
  const [filter, setFilter] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const last = useRef<Element>(null)
  const search = text.trim().toLowerCase()
  const shown = useMemo(() => {
    const has = (l: Line) =>
      !search ||
      `${l.tag} ${l.who ?? ""} ${l.text} ${l.end ?? ""}`
        .toLowerCase()
        .includes(search)
    return (held ?? latest).filter((l) => filters[filter][1](l) && has(l))
  }, [held, latest, filters, filter, search])
  const newest = held?.at(-1)?.id
  const missed = held
    ? latest.length - 1 - latest.findLastIndex((l) => l.id === newest)
    : 0

  useLayoutEffect(() => {
    const [view, rows] = [box.current, list.current]
    if (held || !view || !rows) return
    view.scrollTop = view.scrollHeight
    // New lines push the others up instead of making them jump.
    const before = last.current
    const added = before?.isConnected
      ? rows.getBoundingClientRect().bottom -
        before.getBoundingClientRect().bottom
      : 0
    last.current = rows.lastElementChild
    if (
      added > 1 &&
      added < view.clientHeight &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      rows.animate(
        [{ transform: `translateY(${added}px)` }, { transform: "none" }],
        {
          duration: 320,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          composite: "add",
        }
      )
  }, [held, shown])

  const scroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = box.current!
    const down = scrollHeight - scrollTop - clientHeight < 24
    if (down && held) setHeld(null)
    if (!down && !held) setHeld(latest)
  }
  const download = () => {
    const link = document.createElement("a")
    link.href = URL.createObjectURL(
      new Blob([shown.map(asText).join("\n")], { type: "text/plain" })
    )
    link.download = `${file}.log`
    link.click()
    URL.revokeObjectURL(link.href)
  }
  return (
    <section
      className={cn(
        surface,
        "h-[calc(100dvh-13.5rem)] min-h-96 max-lg:h-[calc(100dvh-16rem)]"
      )}
    >
      <div className="flex flex-wrap items-center gap-2 p-4">
        {source}
        <Input
          type="search"
          className="w-64 max-sm:w-full"
          placeholder="Search"
          aria-label="Search the log"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {filters.length > 1 && (
          <Segments
            label="Show"
            value={filter}
            onChange={setFilter}
            options={filters.map(([name], i) => [i, name])}
          />
        )}
        <div className="ml-auto flex gap-2">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Copy"
            title="Copy"
            onClick={() => copy(shown.map(asText).join("\n"))}
          >
            <CopyIcon />
          </Button>
          <Button
            variant="secondary"
            size="icon"
            aria-label="Download"
            title="Download"
            onClick={download}
          >
            <DownloadIcon />
          </Button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <Load query={query}>
          {() =>
            shown.length ? (
              <div
                ref={box}
                onScroll={scroll}
                className="h-full overflow-x-hidden overflow-y-auto py-2 [overflow-anchor:none]"
              >
                <div className="overflow-clip">
                  <ul ref={list}>
                    {shown.map((l) => (
                      <Row
                        key={l.id}
                        line={l}
                        search={search}
                        onPick={setText}
                      />
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <Blank>{search ? "No matches" : "Empty"}</Blank>
            )
          }
        </Load>
        {held && (
          <Button
            className="absolute bottom-4 left-1/2 -translate-x-1/2 shadow-lg"
            onClick={() => setHeld(null)}
          >
            <ArrowDownIcon />
            {missed > 0 ? `${count(missed)} new` : "Latest"}
          </Button>
        )}
      </div>
      <div className="flex h-10 items-center justify-between border-t px-6 text-[13px] text-muted-foreground tabular-nums">
        <span>{count(shown.length)} lines</span>
        <span className="flex items-center gap-2">
          <Dot ok={held ? null : true} live={!held} />
          {held ? "Paused" : "Live"}
        </span>
      </div>
    </section>
  )
}

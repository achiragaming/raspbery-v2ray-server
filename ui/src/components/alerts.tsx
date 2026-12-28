import { Link } from "@tanstack/react-router"
import { useState } from "react"
import { BellIcon } from "@/components/icons"
import { Blank, Dot } from "@/components/panel"
import { Segments } from "@/components/segments"
import { Button } from "@/components/ui/button"
import { Sheet } from "@/components/ui/sheet"
import { queries } from "@/lib/api"
import { ago, clock, count, when } from "@/lib/format"
import { useQuery } from "@/lib/query"

const SEEN = "events-seen"

function read() {
  if (import.meta.env.SSR) return 0
  try {
    return Number(localStorage.getItem(SEEN))
  } catch {
    return 0
  }
}

/** What happened lately. The dot is there until someone looked. */
export function Alerts() {
  const o = useQuery(queries.overview).data
  const [open, setOpen] = useState(false)
  const [show, setShow] = useState<"events" | "warnings">("events")
  const [seen, setSeen] = useState(read)
  const events = o?.events ?? []
  const fresh = events.some((e) => e.ok === false && e.time > seen)
  const look = () => {
    setOpen(true)
    const now = Date.now() / 1000
    setSeen(now)
    try {
      localStorage.setItem(SEEN, String(now))
    } catch {
      // Private windows can refuse storage.
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={fresh ? "Events, something new" : "Events"}
        title="Events"
        className="relative"
        onClick={look}
      >
        <BellIcon />
        {fresh && (
          <span className="absolute top-2.5 right-2.5 size-2 rounded-full bg-destructive" />
        )}
      </Button>
      <Sheet
        item={open ? "Events" : null}
        onClose={() => setOpen(false)}
        title={(t) => t}
        footer={() => (
          <Button
            variant="secondary"
            nativeButton={false}
            onClick={() => setOpen(false)}
            render={<Link to="/clash/logs" />}
          >
            Logs
          </Button>
        )}
      >
        {() => (
          <div className="grid gap-4">
            <Segments
              label="Show"
              value={show}
              onChange={setShow}
              options={[
                ["events", "Events"],
                ["warnings", `Warnings (${count(o?.problems.hour)})`],
              ]}
            />
            {show === "events" ? (
              events.length ? (
                <ul className="divide-y">
                  {events.map((e, i) => (
                    <li
                      key={`${e.time}-${i}`}
                      className="flex min-h-14 items-center gap-3 py-2.5"
                    >
                      <Dot ok={e.ok} />
                      <span className="min-w-0 flex-1 break-words">
                        {e.text}
                      </span>
                      <time
                        className="shrink-0 text-[13px] text-muted-foreground tabular-nums"
                        title={when(e.time)}
                      >
                        {ago(e.time)}
                      </time>
                    </li>
                  ))}
                </ul>
              ) : (
                <Blank>None yet</Blank>
              )
            ) : o?.problems.recent.length ? (
              <ul className="grid gap-3">
                {o.problems.recent.map((p, i) => (
                  <li
                    key={`${p.time}-${i}`}
                    className="grid gap-0.5 text-[13px] leading-5"
                  >
                    <time className="text-muted-foreground tabular-nums">
                      {clock(p.time)}
                    </time>
                    <span className="[overflow-wrap:anywhere]">{p.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Blank>No warnings</Blank>
            )}
          </div>
        )}
      </Sheet>
    </>
  )
}

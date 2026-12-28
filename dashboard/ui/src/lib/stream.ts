import type { QueryClient } from "@tanstack/react-query"
import type { Seconds } from "@/lib/api"
import { reloadIfOld } from "@/lib/version"

type Message = { topic: string; set?: unknown; add?: unknown }
type Log = { text?: string; log?: unknown[] }

const KEEP = 1000
const LOG = /^(containers|pihole)\/.*logs/
const STREAMED =
  /^(overview|traffic|live|connections|proxies|lines|containers\/\w+\/logs|pihole\/logs\/\w+)$/

/** What the stream delivers right now. The rest is asked for again and again. */
const flowing = new Set<string>()

export const every = (time: number) => (query: { queryKey: string[] }) =>
  flowing.has(query.queryKey[0]) ? false : time

function extend(old: Log | undefined, add: unknown): Log | undefined {
  if (!old) return old
  if (typeof add === "string") {
    const lines = (old.text + add).split("\n")
    return { text: lines.slice(-KEEP - 1).join("\n") }
  }
  return { ...old, log: [...old.log!, ...(add as unknown[])].slice(-KEEP) }
}

/** Keeps one stream open for whatever the page shows. */
export function startStream(client: QueryClient) {
  const cache = client.getQueryCache()
  let source: EventSource | undefined
  let open = ""
  let lost = false
  let timer = 0

  const receive = ({ topic, set, add }: Message) => {
    flowing.add(topic)
    const queryKey = [topic]
    if (topic === "traffic" && add) {
      client.setQueryData<Seconds>(queryKey, (old = []) => {
        const last = old.at(-1)?.[0] ?? 0
        return [...old, ...(add as Seconds).filter((s) => s[0] > last)].slice(
          -120
        )
      })
      return
    }
    if (add !== undefined) {
      client.setQueryData<Log>(queryKey, (old) => extend(old, add))
      return
    }
    // An answer still on its way is older than this one.
    if (LOG.test(topic))
      void client.cancelQueries({ queryKey }, { silent: true })
    client.setQueryData(queryKey, set)
  }

  const stop = () => {
    source?.close()
    source = undefined
    open = ""
  }

  const update = () => {
    timer = 0
    const topics = document.hidden
      ? []
      : cache
          .getAll()
          .filter((q) => q.isActive())
          .map((q) => String(q.queryKey[0]))
          .filter((key) => STREAMED.test(key))
          .sort()
    const wanted = topics.join(",")
    if (wanted === open) return
    stop()
    flowing.forEach((key) => topics.includes(key) || flowing.delete(key))
    if (!wanted) return
    open = wanted
    source = new EventSource(`/api/stream?topics=${encodeURIComponent(wanted)}`)
    source.onopen = () => {
      if (lost) void reloadIfOld()
      lost = false
    }
    source.onmessage = (e) => receive(JSON.parse(e.data))
    source.onerror = () => {
      lost = true
      const stopped = [...flowing]
      flowing.clear()
      stopped.forEach(
        (key) => void client.invalidateQueries({ queryKey: [key] })
      )
      if (source?.readyState === EventSource.CLOSED) {
        stop()
        window.setTimeout(plan, 5000)
      }
    }
  }
  const plan = () => {
    timer ||= window.setTimeout(update, 30)
  }
  cache.subscribe((event) => {
    if (event.type.startsWith("observer")) plan()
  })
  document.addEventListener("visibilitychange", plan)
}

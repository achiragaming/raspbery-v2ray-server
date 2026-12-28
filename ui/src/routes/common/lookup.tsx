import { createFileRoute } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { text } from "@/components/form"
import { Dot, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, type SiteLookup as Result } from "@/lib/api"
import { routeName, targetName } from "@/lib/format"
import { cn } from "@/lib/utils"

const row = "flex min-h-11 items-center justify-between gap-6 px-6 py-2 text-sm"

function SiteLookup() {
  const [site, setSite] = useState("")
  const lookup = useQuery({
    queryKey: ["lookup", site],
    queryFn: () => api<Result>(`/lookup?site=${encodeURIComponent(site)}`),
    enabled: !!site,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  const r = lookup.data
  return (
    <Panel title="Site lookup" flush>
      <form
        className="flex gap-2 p-6"
        onSubmit={(event) => {
          event.preventDefault()
          const next = text(new FormData(event.currentTarget), "site")
          if (next === site) lookup.refetch()
          else setSite(next)
        }}
      >
        <Input
          name="site"
          placeholder="github.com"
          aria-label="Domain or URL"
          required
          spellCheck={false}
        />
        <Button
          type="submit"
          variant="outline"
          className="w-24"
          disabled={lookup.isFetching}
        >
          {lookup.isFetching ? "Checking" : "Check"}
        </Button>
      </form>
      {lookup.error && (
        <p className="px-6 pb-6 text-sm text-destructive">
          {lookup.error.message}
        </p>
      )}
      {r && (
        <dl
          className={cn("divide-y border-t", lookup.isFetching && "opacity-50")}
        >
          <div className={row}>
            <dt className="text-muted-foreground">DNS</dt>
            <dd className="flex min-w-0 items-center gap-2">
              <Dot ok={r.dns ? !r.dns.blocked : null} />
              <span className="min-w-0 break-all">
                {r.dns
                  ? `${r.dns.blocked ? "Blocked" : "Allowed"}${r.dns.by ? ` by ${r.dns.by}` : ""}`
                  : "Pi-hole is down"}
              </span>
            </dd>
          </div>
          <div className={row}>
            <dt className="text-muted-foreground">Route</dt>
            <dd>{r.route ? routeName(r.route.path) : "Unknown"}</dd>
          </div>
          {r.route && (
            <div className={row}>
              <dt className="text-muted-foreground">Rule</dt>
              <dd className="min-w-0 break-all">
                {r.route.rule === "Match" ? "Default" : r.route.rule}
              </dd>
            </div>
          )}
          {r.results.map((n) => (
            <div key={n.node} className={row}>
              <dt className="truncate text-muted-foreground">
                {targetName(n.node)} latency
              </dt>
              <dd
                className={cn(
                  "tabular-nums",
                  n.error && "text-muted-foreground"
                )}
              >
                {n.error ?? `${n.ms} ms`}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  )
}

export const Route = createFileRoute("/common/lookup")({
  component: SiteLookup,
})

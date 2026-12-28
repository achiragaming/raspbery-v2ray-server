import { createFileRoute } from "@tanstack/react-router"
import { Art } from "@/components/art"
import { text } from "@/components/form"
import { GlobeIcon, ShieldIcon, WorkflowIcon } from "@/components/icons"
import { Dot, Page, Panel, Round } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { api, type SiteLookup as Result } from "@/lib/api"
import { routeName, targetName } from "@/lib/format"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

const card = "flex items-start gap-4 rounded-[1.75rem] border bg-card p-6"
const big =
  "font-display text-2xl leading-8 font-semibold tracking-tight [overflow-wrap:anywhere]"

function Answer({ r }: { r: Result }) {
  const best = Math.max(1, ...r.results.map((n) => n.ms ?? 0))
  return (
    <>
      <div className="grid gap-3 md:grid-cols-2">
        <div className={card}>
          <Round icon={ShieldIcon} on={!!r.dns && !r.dns.blocked} />
          <div className="grid min-w-0 gap-1">
            <span className="text-[13px] text-muted-foreground">Pi-hole</span>
            <span className={big}>
              {r.dns ? (r.dns.blocked ? "Blocked" : "Allowed") : "Down"}
            </span>
            {r.dns?.by && (
              <span className="text-sm break-all text-muted-foreground">
                By {r.dns.by}
              </span>
            )}
          </div>
        </div>
        <div className={card}>
          <Round icon={WorkflowIcon} on={!!r.route} />
          <div className="grid min-w-0 gap-1">
            <span className="text-[13px] text-muted-foreground">Clash</span>
            <span className={big}>
              {r.route ? routeName(r.route.path) : "Unknown"}
            </span>
            {r.route && (
              <span className="text-sm break-all text-muted-foreground">
                {r.route.rule === "Match" ? "Default route" : r.route.rule}
              </span>
            )}
          </div>
        </div>
      </div>
      <Panel title="How fast each way is" flush>
        <ul className="grid gap-1 px-6 pb-6">
          {r.results.map((n) => (
            <li key={n.node} className="flex h-11 items-center gap-4 text-sm">
              <Dot ok={!n.error} />
              <span className="w-32 truncate sm:w-44">
                {targetName(n.node)}
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-foreground/[0.07]">
                <span
                  className="block h-full rounded-full bg-chart-1"
                  style={{ width: `${((n.ms ?? 0) / best) * 100}%` }}
                />
              </span>
              <span
                className={cn(
                  "w-24 text-right tabular-nums",
                  n.error && "truncate text-muted-foreground"
                )}
                title={n.error}
              >
                {n.error ?? `${n.ms} ms`}
              </span>
            </li>
          ))}
        </ul>
      </Panel>
    </>
  )
}

function SiteLookup() {
  const { site = "" } = Route.useSearch()
  const navigate = Route.useNavigate()
  const lookup = useQuery({
    queryKey: ["lookup", site],
    queryFn: () => api<Result>(`/lookup?site=${encodeURIComponent(site)}`),
    enabled: !!site,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
  return (
    <Page title="Site lookup">
      <form
        key={site}
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const next = text(new FormData(event.currentTarget), "site")
          if (next === site) void lookup.refetch()
          else
            void navigate({
              search: { site: next },
              replace: true,
              viewTransition: false,
            })
        }}
      >
        <Input
          name="site"
          placeholder="github.com"
          aria-label="Domain or URL"
          required
          autoFocus={!site}
          defaultValue={site}
          autoCapitalize="none"
          spellCheck={false}
          className="h-12"
        />
        <Button
          type="submit"
          size="lg"
          className="w-32"
          disabled={lookup.isFetching}
        >
          {lookup.isFetching ? "Checking" : "Check"}
        </Button>
      </form>
      {lookup.error && (
        <p className="px-4 text-sm text-destructive">{lookup.error.message}</p>
      )}
      {lookup.data ? (
        <div
          className={cn(
            "grid gap-3 transition-opacity duration-300",
            lookup.isFetching && "opacity-50"
          )}
        >
          <Answer r={lookup.data} />
        </div>
      ) : (
        !lookup.error && (
          <div className="grid justify-items-center py-6">
            {lookup.isFetching ? (
              <GlobeIcon className="my-32 size-10 animate-pulse text-muted-foreground" />
            ) : (
              <Art
                name="world"
                width={320}
                className="float aspect-square w-80 object-contain"
              />
            )}
          </div>
        )
      )}
    </Page>
  )
}

export const Route = createFileRoute("/common/lookup")({
  validateSearch: (search): { site?: string } => ({
    site: typeof search.site === "string" ? search.site : undefined,
  }),
  component: SiteLookup,
})

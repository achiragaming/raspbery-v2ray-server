import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useRef } from "react"
import { Loader2Icon, TriangleAlertIcon } from "@/components/icons"
import { Art } from "@/components/art"
import { Load, Page, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Updates } from "@/lib/api"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

function State({ u }: { u: Updates }) {
  if (u.step)
    return (
      <>
        <Loader2Icon className="size-5 animate-spin" />
        {u.step.text}
        {u.step.percent !== null && ` ${u.step.percent}%`}
      </>
    )
  if (u.looking)
    return (
      <>
        <Loader2Icon className="size-5 animate-spin" />
        Looking for a new version
      </>
    )
  if (u.newer) return `Version ${u.latest!.version} is out.`
  return u.latest ? "This is the newest version." : "No newer version found."
}

function Dashboard({ u }: { u: Updates }) {
  const { mutate, isPending } = useAction()
  const busy = isPending || !!u.step || u.looking
  const notes = u.newer
    ? u
        .latest!.notes.split("\n")
        .map((line) => line.replace(/^\s*[-*#]+\s*/, "").trim())
        .filter(Boolean)
    : []
  return (
    <Panel
      title="Dashboard"
      className="relative"
      detail={<Badge variant="secondary">{u.version}</Badge>}
      footer={
        <>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => mutate({ path: "/updates/check" })}
          >
            Check again
          </Button>
          <Button
            disabled={busy || !u.newer}
            onClick={() => mutate({ path: "/updates" })}
          >
            Update
          </Button>
        </>
      }
    >
      <Art
        name="settings"
        width={240}
        className="pointer-events-none absolute top-5 right-8 size-44 object-contain max-lg:hidden"
      />
      <div className="relative grid max-w-2xl gap-4 text-sm">
        <p className="flex min-h-9 items-center gap-3 font-display text-2xl font-semibold tracking-tight tabular-nums">
          <State u={u} />
        </p>
        {notes.length > 0 && (
          <ul className="grid list-disc gap-1 pl-5 text-pretty marker:text-muted-foreground">
            {notes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {u.problem && (
          <p className="flex items-start gap-2 text-destructive">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
            {u.problem}
          </p>
        )}
        <p className="text-[13px] text-pretty text-muted-foreground">
          Updates come from GitHub over your normal internet ({u.card}), not the
          VPN, so GitHub sees your own address. The internet at home keeps
          working meanwhile. If the new version doesn't start, this one comes
          back.
        </p>
      </div>
    </Panel>
  )
}

function UpdatesPage() {
  const query = useQuery(queries.updates)
  const version = query.data?.version
  const first = useRef(version)
  useEffect(() => {
    first.current ??= version
    // The page itself is part of what was updated.
    if (version && version !== first.current) location.reload()
  }, [version])
  return (
    <Page title="Updates">
      <Load query={query}>{(u) => <Dashboard u={u} />}</Load>
    </Page>
  )
}

export const Route = createFileRoute("/settings/updates")({
  loader: load([queries.updates]),
  component: UpdatesPage,
})

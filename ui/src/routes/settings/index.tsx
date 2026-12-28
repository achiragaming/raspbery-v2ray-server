import { createFileRoute } from "@tanstack/react-router"
import { Page } from "@/components/panel"
import { Slides, type Slide } from "@/components/slides"
import { queries } from "@/lib/api"
import { ago, many } from "@/lib/format"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

function Settings() {
  const containers = useQuery(queries.overview).data?.containers
  const open = useQuery(queries.me).data?.open
  const second = useQuery(queries.twoFactor).data
  const sessions = useQuery(queries.sessions).data?.length ?? 0
  const web = useQuery(queries.addresses).data?.now.web
  const tunnel = useQuery(queries.tunnel).data
  const updates = useQuery(queries.updates).data
  const saved = useQuery(queries.backups).data
  const running = containers?.filter(
    (c) => c.state === "running" && c.health !== "unhealthy"
  ).length
  const last = saved?.dashboard[0]
  const healthy = containers?.length === running
  const slides: Slide[] = [
    {
      to: "/settings/passwords",
      title: "Passwords",
      art: "key",
      ok: open === undefined ? null : !open,
      detail: open === undefined ? "" : open ? "Not set" : "Set",
    },
    {
      to: "/settings/sign-in",
      title: "Sign-in",
      art: "shield",
      ok: second?.on ? true : null,
      detail:
        second &&
        `${second.on ? "Two steps" : "One step"}, ${many(sessions, "browser")}`,
    },
    {
      to: "/settings/addresses",
      title: "Addresses",
      art: "lines",
      detail: web,
    },
    {
      to: "/settings/remote",
      title: "Remote access",
      art: "world",
      ok: tunnel?.on ? tunnel.connected : null,
      detail:
        tunnel &&
        (tunnel.on ? (tunnel.connected ? "On" : "Connecting") : "Off"),
    },
    {
      to: "/settings/containers",
      title: "Containers",
      art: "blocks",
      ok: containers ? healthy : null,
      detail: containers && `${running} of ${containers.length} running`,
    },
    {
      to: "/settings/updates",
      title: "Updates",
      art: "refresh",
      ok: updates ? !updates.newer : null,
      detail:
        updates &&
        (updates.newer
          ? `${updates.latest!.version} is out`
          : `Version ${updates.version}`),
    },
    {
      to: "/settings/backups",
      title: "Backups",
      art: "discs",
      ok: last ? true : null,
      detail: saved && (last ? ago(last / 1000) : "None yet"),
    },
  ]
  return (
    <Page title="Settings">
      <Slides slides={slides} />
    </Page>
  )
}

export const Route = createFileRoute("/settings/")({
  loader: load([
    queries.overview,
    queries.me,
    queries.twoFactor,
    queries.sessions,
    queries.addresses,
    queries.tunnel,
    queries.updates,
    queries.backups,
  ]),
  component: Settings,
})

import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { ConfigDiagram } from "@/components/config-diagram"
import { ConfigSwitch } from "@/components/config-switch"
import { Load, Page, Panel } from "@/components/panel"
import { queries } from "@/lib/api"
import { useQuery } from "@/lib/query"

function Diagram() {
  const query = useQuery(queries.configs)
  const proxies = useQuery(queries.proxies).data
  return (
    <Page title="Diagram" actions={<ConfigSwitch className="min-w-40" />}>
      <Load query={query}>
        {(configs) => {
          const active = configs.find((c) => c.active)!
          return (
            <Panel flush className="pt-4">
              <ConfigDiagram config={active} proxies={proxies} />
            </Panel>
          )
        }}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/clash/diagram")({
  loader: load([
    queries.configs,
    queries.proxies,
    queries.system,
    queries.devices,
    queries.lines,
    queries.live,
    queries.tunnel,
    queries.overview,
  ]),
  component: Diagram,
})

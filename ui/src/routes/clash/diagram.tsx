import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { ConfigDiagram } from "@/components/config-diagram"
import { Load, Panel } from "@/components/panel"
import { queries } from "@/lib/api"
import { useQuery } from "@/lib/query"

function Diagram() {
  const query = useQuery(queries.configs)
  const proxies = useQuery(queries.proxies).data
  return (
    <Load query={query}>
      {(configs) => {
        const active = configs.find((c) => c.active)!
        return (
          <Panel title={active.name} flush>
            <ConfigDiagram config={active} proxies={proxies} />
          </Panel>
        )
      }}
    </Load>
  )
}

export const Route = createFileRoute("/clash/diagram")({
  loader: load([
    queries.configs,
    queries.proxies,
    queries.system,
    queries.lines,
    queries.live,
    queries.tunnel,
    queries.devices,
    queries.overview,
  ]),
  component: Diagram,
})

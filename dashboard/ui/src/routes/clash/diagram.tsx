import { useQuery } from "@tanstack/react-query"
import { ConfigDiagram } from "@/components/config-diagram"
import { Load, Panel } from "@/components/panel"
import { queries } from "@/lib/api"

export function Diagram() {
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

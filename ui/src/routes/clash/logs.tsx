import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useCallback } from "react"
import { LogView, type LogFilter } from "@/components/log-view"
import { Page } from "@/components/panel"
import { queries, type Device } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { clashLines } from "@/lib/logs"

const NONE: Device[] = []
const FILTERS: LogFilter[] = [
  ["All", () => true],
  ["Connections", (l) => l.who !== undefined],
  ["Problems", (l) => l.tone !== "plain"],
]

function ClashLogs() {
  const devices = useQuery(queries.devices).data?.devices ?? NONE
  const system = useQuery(queries.system).data
  const lines = useCallback(
    (d: { text: string }) => clashLines(d.text, devices, system?.pihole_ip),
    [devices, system]
  )
  return (
    <Page title="Clash logs">
      <LogView
        query={useQuery(queries.logs("clash"))}
        lines={lines}
        filters={FILTERS}
        file="clash"
      />
    </Page>
  )
}

export const Route = createFileRoute("/clash/logs")({
  loader: load([queries.logs("clash"), queries.devices, queries.system]),
  component: ClashLogs,
})

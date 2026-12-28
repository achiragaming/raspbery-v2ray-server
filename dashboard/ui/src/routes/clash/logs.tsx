import { useQuery } from "@tanstack/react-query"
import { useCallback } from "react"
import { LogView, type LogFilter } from "@/components/log-view"
import { queries, type Device } from "@/lib/api"
import { clashLines } from "@/lib/logs"

const NONE: Device[] = []
const FILTERS: LogFilter[] = [
  ["All", () => true],
  ["Connections", (l) => l.who !== undefined],
  ["Problems", (l) => l.tone !== "plain"],
]

export function ClashLogs() {
  const devices = useQuery(queries.devices).data?.devices ?? NONE
  const lines = useCallback(
    (d: { text: string }) => clashLines(d.text, devices),
    [devices]
  )
  return (
    <LogView
      query={useQuery(queries.logs("clash"))}
      lines={lines}
      filters={FILTERS}
      file="clash"
    />
  )
}

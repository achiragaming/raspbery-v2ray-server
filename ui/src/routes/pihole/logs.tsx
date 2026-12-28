import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useCallback, useState } from "react"
import { LogView, type LogFilter } from "@/components/log-view"
import { OptionSelect } from "@/components/option-select"
import { Page } from "@/components/panel"
import { queries, type Device } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { dnsLines, plainLines, type Entry } from "@/lib/logs"

const NONE: Device[] = []
const FILES = [
  { value: "dnsmasq", label: "DNS and DHCP" },
  { value: "ftl", label: "Pi-hole" },
  { value: "webserver", label: "API" },
]
const DNS: LogFilter[] = [
  ["All", () => true],
  ["Queries", (l) => l.tag === "Query"],
  ["Blocked", (l) => l.tag === "Blocked"],
]
const PLAIN: LogFilter[] = [
  ["All", () => true],
  ["Problems", (l) => l.tone !== "plain"],
]

function PiholeLogs() {
  const [file, setFile] = useState("dnsmasq")
  const dns = file === "dnsmasq"
  const query = useQuery(queries.piholeLog(file))
  const devices = useQuery(queries.devices).data?.devices ?? NONE
  const system = useQuery(queries.system).data
  const lines = useCallback(
    (d: { log: Entry[] }) =>
      dns ? dnsLines(d.log, devices, system) : plainLines(d.log),
    [dns, devices, system]
  )
  return (
    <Page title="Logs">
      <LogView
        key={file}
        query={query}
        lines={lines}
        filters={dns ? DNS : PLAIN}
        file={`pihole-${file}`}
        source={
          <OptionSelect
            label="Log"
            className="w-40"
            value={file}
            onChange={setFile}
            options={FILES}
          />
        }
      />
    </Page>
  )
}

export const Route = createFileRoute("/pihole/logs")({
  loader: load([
    queries.pihole("logs/dnsmasq"),
    queries.devices,
    queries.system,
  ]),
  component: PiholeLogs,
})

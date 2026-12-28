import { nameOf } from "@/components/device-about"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { queries, useAction, type Device } from "@/lib/api"
import { targetName } from "@/lib/format"
import { useQuery } from "@/lib/query"

/** Which way a device goes to the internet. */
export function RouteSelect({
  device: d,
  className,
}: {
  device: Device
  className?: string
}) {
  const targets = useQuery(queries.devices).data?.targets ?? []
  const { mutate } = useAction()
  return (
    <OptionSelect
      label={`Route for ${nameOf(d)}`}
      className={className}
      value={d.target ?? "DEFAULT"}
      options={targetOptions(["DEFAULT", ...targets]).map((o) =>
        o.value === "DEFAULT" ? { ...o, label: "Default" } : o
      )}
      onChange={(target) =>
        mutate({
          path: `/devices/${d.ip}`,
          method: "PUT",
          body: { name: d.name ?? "", mac: d.mac ?? "", target },
          done: "Route changed",
        })
      }
    />
  )
}

const WAYS = {
  default: { label: "Default route", path: "/default" },
  dns: { label: "DNS route", path: "/dns-route" },
}

function WaySelect({
  way,
  className,
}: {
  way: keyof typeof WAYS
  className?: string
}) {
  const routing = useQuery(queries.routing).data
  const { mutate } = useAction()
  const { label, path } = WAYS[way]
  return (
    <OptionSelect
      label={label}
      className={className}
      value={routing?.[way] ?? ""}
      options={targetOptions(
        (routing?.targets ?? []).filter((t) => t !== "REJECT")
      )}
      onChange={(target) =>
        mutate({
          path,
          body: { target },
          done: `${label} is ${targetName(target)}`,
        })
      }
    />
  )
}

/** Which way everything goes that no rule and no device route is about. */
export const DefaultRoute = (props: { className?: string }) => (
  <WaySelect way="default" {...props} />
)

/** Which way Clash asks its DNS servers. */
export const DnsRoute = (props: { className?: string }) => (
  <WaySelect way="dns" {...props} />
)

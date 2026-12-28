import { createFileRoute, Link } from "@tanstack/react-router"
import { useContext, useState } from "react"
import { DayBars, DOWN, UP, UsageChart } from "@/components/charts"
import { DeviceAbout, nameOf } from "@/components/device-about"
import { DeviceSites } from "@/components/device-sites"
import { ArrowLeftIcon } from "@/components/icons"
import { Blank, ChartPanel, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Segments } from "@/components/segments"
import { Button } from "@/components/ui/button"
import { queries } from "@/lib/api"
import { bytes } from "@/lib/format"
import { load } from "@/lib/load"
import { Sampling, useQuery } from "@/lib/query"
import { useSiteRule } from "@/lib/site-rule"

function ClashDevice() {
  const { ip } = Route.useParams()
  const [days, setDays] = useState(1)
  const sampling = useContext(Sampling)
  const devices = useQuery(queries.devices).data?.devices ?? []
  const device = sampling ? devices[0] : devices.find((d) => d.ip === ip)
  const today = useQuery(queries.usage(1)).data?.devices.find(
    (d) => d.ip === ip
  )
  const usage = useQuery(queries.usage(days, { device: ip }))
  const siteRule = useSiteRule({
    ip,
    name: device ? nameOf(device) : ip,
  })
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button
          variant="outline"
          size="icon"
          aria-label="All devices"
          nativeButton={false}
          render={<Link to="/clash/devices" />}
        >
          <ArrowLeftIcon />
        </Button>
        <span className="flex-1 text-sm text-muted-foreground">
          All devices
        </span>
        <Segments
          label="Period"
          value={days}
          onChange={setDays}
          options={[
            [1, "24 hours"],
            [7, "7 days"],
            [30, "30 days"],
          ]}
        />
      </div>
      {device && (
        <DeviceAbout
          device={device}
          by="clash"
          today={today && today.down + today.up}
          others={devices.filter(
            (d) => d.ip !== ip && !!d.name && d.name === device.name
          )}
        />
      )}
      {device && <DeviceSites device={device} />}
      <Load query={usage}>
        {(u) => (
          <>
            <ChartPanel
              figures={[
                { label: "Download", value: bytes(u.total[0]) },
                { label: "Upload", value: bytes(u.total[1]) },
              ]}
            >
              {days === 1 ? (
                <UsageChart points={u.points} series={[DOWN, UP]} />
              ) : (
                <DayBars points={u.points} series={[DOWN, UP]} />
              )}
            </ChartPanel>
            <Panel title="Where its data goes" flush>
              {u.sites.length ? (
                <ul className="divide-y border-t">
                  {u.sites.slice(0, 12).map((s) => (
                    <li
                      key={s.name}
                      className="flex h-12 items-center gap-4 px-6 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {s.name || "Other"}
                      </span>
                      <span className="tabular-nums">
                        {bytes(s.down + s.up)}
                      </span>
                      {s.name ? (
                        <RowMenu label={s.name} items={siteRule(s.name)} />
                      ) : (
                        <span className="size-7" />
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <Blank>Nothing yet</Blank>
              )}
            </Panel>
          </>
        )}
      </Load>
    </>
  )
}

export const Route = createFileRoute("/clash/devices_/$ip")({
  loader: ({ params: { ip } }) =>
    load([
      queries.devices,
      queries.usage(1),
      queries.usage(1, { device: ip }),
      queries.routing,
    ])(),
  component: ClashDevice,
})

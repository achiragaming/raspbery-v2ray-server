import { createFileRoute } from "@tanstack/react-router"
import { useContext, useState } from "react"
import { DayBars, DOWN, UP, UsageChart } from "@/components/charts"
import { DeviceAbout, nameOf, RenameDevice } from "@/components/device-about"
import {
  DeviceBlocking,
  DeviceLookups,
  DeviceNames,
} from "@/components/device-dns"
import { DeviceGroups } from "@/components/device-groups"
import { DeviceSites } from "@/components/device-sites"
import { RenameIcon } from "@/components/icons"
import { Blank, ChartPanel, Load, Page, Panel } from "@/components/panel"
import { Rolling } from "@/components/rolling"
import { RouteSelect } from "@/components/route-select"
import { RowMenu } from "@/components/row-menu"
import { Segments } from "@/components/segments"
import { Button } from "@/components/ui/button"
import { queries, type Device } from "@/lib/api"
import { bytes } from "@/lib/format"
import { load } from "@/lib/load"
import { Sampling, useQuery } from "@/lib/query"
import { useSiteRule } from "@/lib/site-rule"

const VIEWS = ["about", "internet", "dns"] as const
type View = (typeof VIEWS)[number]

function Period({
  days,
  onChange,
}: {
  days: number
  onChange: (days: number) => void
}) {
  return (
    <Segments
      label="Period"
      value={days}
      onChange={onChange}
      options={[
        [1, "24 hours"],
        [7, "7 days"],
        [30, "30 days"],
      ]}
    />
  )
}

function Usage({ ip, days }: { ip: string; days: number }) {
  const usage = useQuery(queries.usage(days, { device: ip }))
  const [down, up] = usage.data?.total ?? [0, 0]
  return (
    <ChartPanel
      figures={[
        {
          label: "Download",
          color: DOWN.color,
          value: <Rolling value={down} format={bytes} />,
        },
        {
          label: "Upload",
          color: UP.color,
          value: <Rolling value={up} format={bytes} />,
        },
      ]}
    >
      <div className="h-60">
        <Load query={usage}>
          {(u) =>
            days === 1 ? (
              <UsageChart points={u.points} />
            ) : (
              <DayBars points={u.points} />
            )
          }
        </Load>
      </div>
    </ChartPanel>
  )
}

/** The sites its data goes to, with what can be done about each. */
function Goes({ device: d, days }: { device: Device; days: number }) {
  const usage = useQuery(queries.usage(days, { device: d.ip }))
  const siteRule = useSiteRule({ ip: d.ip, name: nameOf(d) })
  return (
    <Panel title="Where its data goes" flush>
      <Load query={usage}>
        {(u) =>
          u.sites.length ? (
            <ul className="divide-y pb-2">
              {u.sites.slice(0, 12).map((s) => (
                <li
                  key={s.name}
                  className="flex h-14 items-center gap-4 px-6 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {s.name || "Other"}
                  </span>
                  <span className="tabular-nums">{bytes(s.down + s.up)}</span>
                  {s.name ? (
                    <RowMenu label={s.name} items={siteRule(s.name)} />
                  ) : (
                    <span className="size-8" />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Blank>Nothing yet</Blank>
          )
        }
      </Load>
    </Panel>
  )
}

const halves =
  "grid items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0 [&>*]:grid-cols-[minmax(0,1fr)]"

function DevicePage() {
  const { ip } = Route.useParams()
  const { view = "about" } = Route.useSearch()
  const navigate = Route.useNavigate()
  const [days, setDays] = useState(1)
  const [renaming, setRenaming] = useState(false)
  const sampling = useContext(Sampling)
  const query = useQuery(queries.devices)
  const devices = query.data?.devices ?? []
  const device = sampling ? devices[0] : devices.find((d) => d.ip === ip)
  const today = useQuery(queries.usage(1)).data?.devices.find(
    (d) => d.ip === ip
  )
  return (
    <Page
      title={device ? nameOf(device) : ip}
      back={{ to: "/common/devices", label: "Devices" }}
      actions={
        device && (
          <>
            <Button
              variant="secondary"
              size="icon"
              aria-label="Rename"
              title="Rename"
              onClick={() => setRenaming(true)}
            >
              <RenameIcon />
            </Button>
            <RouteSelect device={device} className="min-w-44" />
          </>
        )
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segments
          label="Show"
          value={view}
          onChange={(view: View) =>
            void navigate({
              search: { view: view === "about" ? undefined : view },
              replace: true,
              viewTransition: false,
            })
          }
          options={[
            ["about", "Overview"],
            ["internet", "Internet"],
            ["dns", "Filter"],
          ]}
        />
        <Period days={days} onChange={setDays} />
      </div>
      {!device ? (
        <Blank>
          {query.error?.message ?? (query.data ? "This device isn't here" : "")}
        </Blank>
      ) : view === "about" ? (
        <>
          <DeviceAbout
            device={device}
            today={today && today.down + today.up}
            others={devices.filter(
              (d) => d.ip !== ip && !!d.name && d.name === device.name
            )}
          />
          <div className={halves}>
            <Usage ip={ip} days={days} />
            <DeviceLookups ip={ip} days={days} />
          </div>
        </>
      ) : view === "internet" ? (
        <>
          <div className={halves}>
            <div className="grid gap-5">
              <DeviceSites device={device} />
            </div>
            <div className="grid gap-5">
              <Usage ip={ip} days={days} />
              <Goes device={device} days={days} />
            </div>
          </div>
        </>
      ) : (
        <div className={halves}>
          <div className="grid gap-5">
            <DeviceLookups ip={ip} days={days} />
            <DeviceNames ip={ip} days={days} />
          </div>
          <div className="grid gap-5">
            <DeviceBlocking ip={ip} />
            <DeviceGroups ip={ip} paused={!!device.dns_paused_until} />
          </div>
        </div>
      )}
      <RenameDevice
        device={renaming && device ? device : null}
        onClose={() => setRenaming(false)}
      />
    </Page>
  )
}

export const Route = createFileRoute("/common/devices_/$ip")({
  validateSearch: (search): { view?: View } => ({
    view: VIEWS.find((v) => v === search.view),
  }),
  loader: ({ params: { ip } }) =>
    load([
      queries.devices,
      queries.usage(1),
      queries.usage(1, { device: ip }),
      queries.deviceQueries(ip, 1),
      queries.deviceDns(ip),
      queries.deviceGroups,
      queries.routing,
    ])(),
  component: DevicePage,
})

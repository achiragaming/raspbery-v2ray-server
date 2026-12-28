import { useQuery } from "@tanstack/react-query"
import {
  createRootRoute,
  createRoute,
  createMemoryHistory,
  createRouter,
  Navigate,
  RouterProvider,
  type RouterHistory,
} from "@tanstack/react-router"
import {
  AppWindowIcon,
  BookMarkedIcon,
  BoxIcon,
  CableIcon,
  CalendarClockIcon,
  ChartAreaIcon,
  EthernetIcon,
  FilesIcon,
  GlobeIcon,
  HistoryIcon,
  KeyRoundIcon,
  LayersIcon,
  LibraryIcon,
  ListIcon,
  ListOrderedIcon,
  LockIcon,
  LogsIcon,
  MonitorSmartphoneIcon,
  NetworkIcon,
  ScrollTextIcon,
  SearchIcon,
  ServerIcon,
  SettingsIcon,
  UsersIcon,
  WorkflowIcon,
  WrenchIcon,
  type Icon,
} from "@/components/icons"
import { useEffect } from "react"
import { Broken } from "@/components/broken"
import { ConfigSwitch } from "@/components/config-switch"
import { Section, Shell } from "@/components/shell"
import { Button } from "@/components/ui/button"
import { api, client, queries } from "@/lib/api"
import { Configs } from "@/routes/clash/configs"
import { Connections } from "@/routes/clash/connections"
import { Diagram } from "@/routes/clash/diagram"
import { Groups } from "@/routes/clash/groups"
import { ClashLogs } from "@/routes/clash/logs"
import { Nodes } from "@/routes/clash/nodes"
import { RuleSets } from "@/routes/clash/rule-sets"
import { Rules } from "@/routes/clash/rules"
import { Services } from "@/routes/clash/services"
import { ClashSettingsPage } from "@/routes/clash/settings"
import { Traffic } from "@/routes/clash/traffic"
import { Devices } from "@/routes/common/devices"
import { SiteLookup } from "@/routes/common/lookup"
import { LinesPage } from "@/routes/common/lines"
import { Schedules } from "@/routes/common/schedules"
import { SystemPage } from "@/routes/common/system"
import { Install } from "@/routes/install"
import { Overview, overviewQueries } from "@/routes/overview"
import { activityQueries, DnsActivity } from "@/routes/pihole/activity"
import { DnsClients } from "@/routes/pihole/clients"
import { PiholeDevice } from "@/routes/pihole/device"
import { deviceListQueries, PiholeDevices } from "@/routes/pihole/devices"
import { Dhcp } from "@/routes/pihole/dhcp"
import { DnsDomains } from "@/routes/pihole/domains"
import { DnsLists } from "@/routes/pihole/lists"
import { PiholeLogs } from "@/routes/pihole/logs"
import { DnsQueries, logQueries } from "@/routes/pihole/queries"
import { DnsRecords } from "@/routes/pihole/records"
import { PiholeSettingsPage } from "@/routes/pihole/settings"
import { DnsTools } from "@/routes/pihole/tools"
import { Account } from "@/routes/settings/account"
import { AddressesPage } from "@/routes/settings/addresses"
import { Backups } from "@/routes/settings/backups"
import { Containers } from "@/routes/settings/containers"
import { SignIn } from "@/routes/sign-in"

const root = createRootRoute({
  component: Shell,
  notFoundComponent: () => <Navigate to="/" />,
})

type Needs = { queryKey: string[] }[]
type Page = [
  path: string,
  label: string,
  icon: Icon,
  component: () => React.ReactNode,
  needs: Needs,
]

/** Show a page once its data is there, so nothing moves afterwards. A service that is down must not hold it up for long. */
const load = (needs: Needs) => async () => {
  if (import.meta.env.SSR) return
  const all = needs.map(({ queryKey }) =>
    client.ensureQueryData({
      queryKey,
      queryFn: () => api(`/${queryKey[0]}`),
      retry: false,
    })
  )
  await Promise.race([
    Promise.allSettled(all),
    new Promise((done) => setTimeout(done, 1500)),
  ])
}

const pihole = (...paths: string[]) => paths.map((path) => queries.pihole(path))

const map = [queries.system, queries.lines, queries.live, queries.overview]

type Group = [heading: React.ReactNode, pages: Page[]]

const section = (
  path: string,
  title: string,
  groups: Group[],
  hidden: [path: string, component: () => React.ReactNode][] = []
) => {
  const nav = groups.map(([heading, pages]) => ({
    heading,
    items: pages.map(([to, label, icon]) => ({
      to: to === "/" ? path : path + to,
      label,
      icon,
    })),
  }))
  const parent = createRoute({
    getParentRoute: () => root,
    path,
    component: () => <Section title={title} groups={nav} />,
  })
  const pages = groups.flatMap(([, pages]) => pages)
  return parent.addChildren([
    ...pages.map(([to, , , component, needs]) =>
      createRoute({
        getParentRoute: () => parent,
        path: to,
        component,
        loader: load(needs),
      })
    ),
    ...hidden.map(([to, component]) =>
      createRoute({ getParentRoute: () => parent, path: to, component })
    ),
  ])
}

const routeTree = root.addChildren([
  createRoute({
    getParentRoute: () => root,
    path: "/",
    component: Overview,
    loader: load(overviewQueries),
  }),
  section("/common", "Common", [
    [
      null,
      [
        [
          "/",
          "Devices",
          MonitorSmartphoneIcon,
          Devices,
          [queries.devices, queries.usage(1)],
        ],
        [
          "/schedules",
          "Schedules",
          CalendarClockIcon,
          Schedules,
          [queries.devices],
        ],
        ["/lookup", "Site lookup", SearchIcon, SiteLookup, []],
        [
          "/lines",
          "Internet lines",
          EthernetIcon,
          LinesPage,
          [queries.lines, queries.live],
        ],
        [
          "/system",
          "System config",
          LockIcon,
          SystemPage,
          [queries.system, queries.overview],
        ],
      ],
    ],
  ]),
  section("/clash", "Clash", [
    [
      "Activity",
      [
        [
          "/",
          "Traffic",
          ChartAreaIcon,
          Traffic,
          [queries.usage(1), queries.devices, queries.live],
        ],
        [
          "/connections",
          "Connections",
          CableIcon,
          Connections,
          [queries.connections, queries.routing],
        ],
        [
          "/logs",
          "Logs",
          LogsIcon,
          ClashLogs,
          [queries.logs("clash"), queries.devices],
        ],
      ],
    ],
    [
      <ConfigSwitch key="config" />,
      [
        [
          "/diagram",
          "Diagram",
          WorkflowIcon,
          Diagram,
          [queries.configs, queries.proxies, ...map],
        ],
        [
          "/nodes",
          "Nodes",
          ServerIcon,
          Nodes,
          [queries.routing, queries.proxies, queries.live],
        ],
        [
          "/groups",
          "Groups",
          LayersIcon,
          Groups,
          [queries.routing, queries.proxies],
        ],
        [
          "/rules",
          "Rules",
          ListOrderedIcon,
          Rules,
          [queries.routing, queries.system],
        ],
        ["/services", "Services", AppWindowIcon, Services, [queries.routing]],
        [
          "/rule-sets",
          "Rule sets",
          LibraryIcon,
          RuleSets,
          [queries.routing, queries.ruleSets],
        ],
      ],
    ],
    [
      "Clash",
      [
        [
          "/configs",
          "Configs",
          FilesIcon,
          Configs,
          [queries.configs, queries.configFile, queries.proxies, ...map],
        ],
        [
          "/settings",
          "Settings",
          SettingsIcon,
          ClashSettingsPage,
          [queries.settings],
        ],
      ],
    ],
  ]),
  section(
    "/pihole",
    "Pi-hole",
    [
      [
        "Queries",
        [
          ["/", "Activity", ChartAreaIcon, DnsActivity, activityQueries],
          [
            "/devices",
            "Devices",
            MonitorSmartphoneIcon,
            PiholeDevices,
            deviceListQueries,
          ],
          ["/queries", "Query log", ScrollTextIcon, DnsQueries, logQueries],
          [
            "/logs",
            "Logs",
            LogsIcon,
            PiholeLogs,
            [...pihole("logs/dnsmasq"), queries.devices],
          ],
        ],
      ],
      [
        "Blocking",
        [
          [
            "/lists",
            "Lists",
            ListIcon,
            DnsLists,
            [...pihole("lists", "groups"), queries.listsUpdate],
          ],
          [
            "/domains",
            "Domains",
            GlobeIcon,
            DnsDomains,
            pihole("domains", "groups"),
          ],
          [
            "/clients",
            "Clients and groups",
            UsersIcon,
            DnsClients,
            pihole("clients", "groups"),
          ],
        ],
      ],
      [
        "Network",
        [
          [
            "/records",
            "Local records",
            BookMarkedIcon,
            DnsRecords,
            pihole("config/dns"),
          ],
          [
            "/dhcp",
            "DHCP",
            NetworkIcon,
            Dhcp,
            [queries.settings, ...pihole("dhcp/leases")],
          ],
        ],
      ],
      [
        "Pi-hole",
        [
          [
            "/tools",
            "Tools",
            WrenchIcon,
            DnsTools,
            pihole(
              "info/messages",
              "info/system",
              "info/version",
              "info/database"
            ),
          ],
          [
            "/settings",
            "Settings",
            SettingsIcon,
            PiholeSettingsPage,
            pihole("config?detailed=true"),
          ],
        ],
      ],
    ],
    [["/devices/$ip", PiholeDevice]]
  ),
  section("/settings", "Settings", [
    [
      null,
      [
        ["/", "Passwords", KeyRoundIcon, Account, []],
        [
          "/addresses",
          "Addresses",
          NetworkIcon,
          AddressesPage,
          [queries.addresses],
        ],
        ["/containers", "Containers", BoxIcon, Containers, [queries.overview]],
        ["/backups", "Backups", HistoryIcon, Backups, [queries.backups]],
      ],
    ],
  ]),
])

export const makeRouter = (history?: RouterHistory) =>
  createRouter({
    routeTree,
    history,
    scrollRestoration: true,
    scrollToTopSelectors: ["#page"],
    defaultErrorComponent: Broken,
    defaultViewTransition: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 2000,
    defaultPendingMs: 1500,
  })

/** Every page that doesn't depend on what is in its address. */
export const paths = Object.keys(makeRouter(createMemoryHistory()).routesByPath)
  .map((path) => path.replace(/(.)\/$/, "$1"))
  .filter((path, i, all) => !path.includes("$") && all.indexOf(path) === i)

export const router = import.meta.env.SSR ? undefined! : makeRouter()

function remember(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem("signed-in", "yes")
    else localStorage.removeItem("signed-in")
  } catch {
    // Private windows can refuse storage.
  }
}

export function App() {
  const me = useQuery(queries.me)
  const signedIn = me.data && me.data.signed_in && me.data.installed
  useEffect(() => {
    // Tells theme.js whether to show the prebuilt page next time.
    if (signedIn !== undefined) remember(signedIn)
  }, [signedIn])
  if (me.data?.signed_in && !me.data.installed) return <Install />
  if (me.data?.signed_in) return <RouterProvider router={router} />
  if (me.data) return <SignIn setup={me.data.setup} />
  if (!me.error) return null
  return (
    <div className="grid min-h-dvh place-content-center justify-items-center gap-4 text-sm">
      {me.error.message}
      <Button variant="outline" onClick={() => me.refetch()}>
        Try again
      </Button>
    </div>
  )
}

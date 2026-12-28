import { createFileRoute } from "@tanstack/react-router"
import {
  BookMarkedIcon,
  ChartAreaIcon,
  GlobeIcon,
  ListIcon,
  LogsIcon,
  MonitorSmartphoneIcon,
  NetworkIcon,
  RouterIcon,
  ScrollTextIcon,
  SettingsIcon,
  UsersIcon,
  WrenchIcon,
} from "@/components/icons"
import { Section, type NavGroup } from "@/components/shell"

const groups: NavGroup[] = [
  {
    heading: "Queries",
    items: [
      { to: "/pihole", label: "Activity", icon: ChartAreaIcon },
      { to: "/pihole/devices", label: "Devices", icon: MonitorSmartphoneIcon },
      { to: "/pihole/queries", label: "Query log", icon: ScrollTextIcon },
      { to: "/pihole/internal", label: "Internal network", icon: RouterIcon },
      { to: "/pihole/logs", label: "Logs", icon: LogsIcon },
    ],
  },
  {
    heading: "Blocking",
    items: [
      { to: "/pihole/lists", label: "Lists", icon: ListIcon },
      { to: "/pihole/domains", label: "Domains", icon: GlobeIcon },
      { to: "/pihole/clients", label: "Clients and groups", icon: UsersIcon },
    ],
  },
  {
    heading: "Network",
    items: [
      { to: "/pihole/records", label: "Local records", icon: BookMarkedIcon },
      { to: "/pihole/dhcp", label: "DHCP", icon: NetworkIcon },
    ],
  },
  {
    heading: "Pi-hole",
    items: [
      { to: "/pihole/tools", label: "Tools", icon: WrenchIcon },
      { to: "/pihole/settings", label: "Settings", icon: SettingsIcon },
    ],
  },
]

export const Route = createFileRoute("/pihole")({
  component: () => <Section title="Pi-hole" groups={groups} />,
})

import { createFileRoute } from "@tanstack/react-router"
import { ConfigSwitch } from "@/components/config-switch"
import {
  AppWindowIcon,
  CableIcon,
  ChartAreaIcon,
  EthernetIcon,
  FilesIcon,
  GlobeIcon,
  LayersIcon,
  LibraryIcon,
  ListOrderedIcon,
  LogsIcon,
  MonitorSmartphoneIcon,
  RouterIcon,
  ServerIcon,
  ShieldIcon,
  SettingsIcon,
  WorkflowIcon,
} from "@/components/icons"
import { Section, type NavGroup } from "@/components/shell"

const groups: NavGroup[] = [
  {
    heading: "Activity",
    items: [
      { to: "/clash", label: "Traffic", icon: ChartAreaIcon },
      {
        to: "/clash/devices",
        label: "Devices",
        icon: MonitorSmartphoneIcon,
      },
      { to: "/clash/protection", label: "Protection", icon: ShieldIcon },
      { to: "/clash/connections", label: "Connections", icon: CableIcon },
      { to: "/clash/internal", label: "Internal network", icon: RouterIcon },
      { to: "/clash/logs", label: "Logs", icon: LogsIcon },
    ],
  },
  {
    heading: <ConfigSwitch />,
    items: [
      { to: "/clash/diagram", label: "Diagram", icon: WorkflowIcon },
      { to: "/clash/nodes", label: "Nodes", icon: ServerIcon },
      { to: "/clash/groups", label: "Groups", icon: LayersIcon },
      { to: "/clash/rules", label: "Rules", icon: ListOrderedIcon },
      { to: "/clash/dns", label: "DNS", icon: GlobeIcon },
      { to: "/clash/services", label: "Services", icon: AppWindowIcon },
      { to: "/clash/rule-sets", label: "Rule sets", icon: LibraryIcon },
    ],
  },
  {
    heading: "Clash",
    items: [
      { to: "/clash/configs", label: "Configs", icon: FilesIcon },
      { to: "/clash/lines", label: "Internet lines", icon: EthernetIcon },
      { to: "/clash/settings", label: "Settings", icon: SettingsIcon },
    ],
  },
]

export const Route = createFileRoute("/clash")({
  component: () => <Section title="Clash" groups={groups} />,
})

import { createFileRoute } from "@tanstack/react-router"
import { ConfigSwitch } from "@/components/config-switch"
import {
  AppWindowIcon,
  CableIcon,
  ChartAreaIcon,
  FilesIcon,
  LayersIcon,
  LibraryIcon,
  ListOrderedIcon,
  LogsIcon,
  ServerIcon,
  SettingsIcon,
  WorkflowIcon,
} from "@/components/icons"
import { Section, type NavGroup } from "@/components/shell"

const groups: NavGroup[] = [
  {
    heading: "Activity",
    items: [
      { to: "/clash", label: "Traffic", icon: ChartAreaIcon },
      { to: "/clash/connections", label: "Connections", icon: CableIcon },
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
      { to: "/clash/services", label: "Services", icon: AppWindowIcon },
      { to: "/clash/rule-sets", label: "Rule sets", icon: LibraryIcon },
    ],
  },
  {
    heading: "Clash",
    items: [
      { to: "/clash/configs", label: "Configs", icon: FilesIcon },
      { to: "/clash/settings", label: "Settings", icon: SettingsIcon },
    ],
  },
]

export const Route = createFileRoute("/clash")({
  component: () => <Section title="Clash" groups={groups} />,
})

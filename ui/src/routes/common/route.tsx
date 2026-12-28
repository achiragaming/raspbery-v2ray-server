import { createFileRoute } from "@tanstack/react-router"
import {
  CalendarClockIcon,
  LockIcon,
  MonitorSmartphoneIcon,
  NetworkIcon,
  SearchIcon,
} from "@/components/icons"
import { Section, type NavGroup } from "@/components/shell"

const groups: NavGroup[] = [
  {
    heading: null,
    items: [
      { to: "/common", label: "Devices", icon: MonitorSmartphoneIcon },
      { to: "/common/home", label: "Home network", icon: NetworkIcon },
      { to: "/common/schedules", label: "Schedules", icon: CalendarClockIcon },
      { to: "/common/lookup", label: "Site lookup", icon: SearchIcon },
      { to: "/common/system", label: "System config", icon: LockIcon },
    ],
  },
]

export const Route = createFileRoute("/common")({
  component: () => <Section title="Common" groups={groups} />,
})

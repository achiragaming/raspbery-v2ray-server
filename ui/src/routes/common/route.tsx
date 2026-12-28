import { createFileRoute } from "@tanstack/react-router"
import {
  CalendarClockIcon,
  EthernetIcon,
  LockIcon,
  MonitorSmartphoneIcon,
  SearchIcon,
} from "@/components/icons"
import { Section, type NavGroup } from "@/components/shell"

const groups: NavGroup[] = [
  {
    heading: null,
    items: [
      { to: "/common", label: "Devices", icon: MonitorSmartphoneIcon },
      { to: "/common/schedules", label: "Schedules", icon: CalendarClockIcon },
      { to: "/common/lookup", label: "Site lookup", icon: SearchIcon },
      { to: "/common/lines", label: "Internet lines", icon: EthernetIcon },
      { to: "/common/system", label: "System config", icon: LockIcon },
    ],
  },
]

export const Route = createFileRoute("/common")({
  component: () => <Section title="Common" groups={groups} />,
})

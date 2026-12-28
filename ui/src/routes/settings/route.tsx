import { createFileRoute } from "@tanstack/react-router"
import {
  BoxIcon,
  HistoryIcon,
  KeyRoundIcon,
  NetworkIcon,
} from "@/components/icons"
import { Section, type NavGroup } from "@/components/shell"

const groups: NavGroup[] = [
  {
    heading: null,
    items: [
      { to: "/settings", label: "Passwords", icon: KeyRoundIcon },
      { to: "/settings/addresses", label: "Addresses", icon: NetworkIcon },
      { to: "/settings/containers", label: "Containers", icon: BoxIcon },
      { to: "/settings/backups", label: "Backups", icon: HistoryIcon },
    ],
  },
]

export const Route = createFileRoute("/settings")({
  component: () => <Section title="Settings" groups={groups} />,
})

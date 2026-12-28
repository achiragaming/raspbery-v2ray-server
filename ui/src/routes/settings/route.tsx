import { createFileRoute } from "@tanstack/react-router"
import {
  BoxIcon,
  CloudDownIcon,
  GlobeIcon,
  HistoryIcon,
  KeyRoundIcon,
  LockIcon,
  NetworkIcon,
} from "@/components/icons"
import { Section, type NavGroup } from "@/components/shell"

const groups: NavGroup[] = [
  {
    heading: null,
    items: [
      { to: "/settings", label: "Passwords", icon: KeyRoundIcon },
      { to: "/settings/sign-in", label: "Sign-in", icon: LockIcon },
      { to: "/settings/addresses", label: "Addresses", icon: NetworkIcon },
      { to: "/settings/remote", label: "Remote access", icon: GlobeIcon },
      { to: "/settings/containers", label: "Containers", icon: BoxIcon },
      { to: "/settings/updates", label: "Updates", icon: CloudDownIcon },
      { to: "/settings/backups", label: "Backups", icon: HistoryIcon },
    ],
  },
]

export const Route = createFileRoute("/settings")({
  component: () => <Section title="Settings" groups={groups} />,
})

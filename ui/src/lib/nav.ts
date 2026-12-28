import {
  AppWindowIcon,
  BookMarkedIcon,
  BoxIcon,
  CableIcon,
  CalendarClockIcon,
  ChartAreaIcon,
  CloudDownIcon,
  EthernetIcon,
  FilesIcon,
  GlobeIcon,
  HistoryIcon,
  HomeDeviceIcon,
  KeyRoundIcon,
  LayersIcon,
  LibraryIcon,
  ListIcon,
  ListOrderedIcon,
  LockIcon,
  LogsIcon,
  MonitorSmartphoneIcon,
  NetworkIcon,
  RouterIcon,
  ScrollTextIcon,
  SearchIcon,
  ServerIcon,
  SettingsIcon,
  ShieldIcon,
  UsersIcon,
  WorkflowIcon,
  WrenchIcon,
  type Icon,
} from "@/components/icons"

export type Place = {
  to: string
  label: string
  icon: Icon
  /** What else someone may look for. */
  also?: string
}
export type Section = Place & { pages: Place[] }

/** Every page, by the part of the house it is in. */
export const SECTIONS: Section[] = [
  {
    to: "/common",
    label: "Network",
    icon: MonitorSmartphoneIcon,
    pages: [
      {
        to: "/common/devices",
        label: "Devices",
        icon: MonitorSmartphoneIcon,
        also: "phones route pause rename",
      },
      {
        to: "/common/home",
        label: "Home network",
        icon: NetworkIcon,
        also: "dhcp router",
      },
      { to: "/common/schedules", label: "Schedules", icon: CalendarClockIcon },
      { to: "/common/lookup", label: "Site lookup", icon: SearchIcon },
      { to: "/common/system", label: "System config", icon: LockIcon },
    ],
  },
  {
    to: "/clash",
    label: "Clash",
    icon: WorkflowIcon,
    pages: [
      { to: "/clash/traffic", label: "Traffic", icon: ChartAreaIcon },
      { to: "/clash/connections", label: "Connections", icon: CableIcon },
      { to: "/clash/nodes", label: "Nodes", icon: ServerIcon, also: "vpn" },
      { to: "/clash/protection", label: "Protection", icon: ShieldIcon },
      { to: "/clash/diagram", label: "Diagram", icon: WorkflowIcon },
      { to: "/clash/groups", label: "Groups", icon: LayersIcon },
      { to: "/clash/rules", label: "Rules", icon: ListOrderedIcon },
      {
        to: "/clash/dns",
        label: "DNS",
        icon: SearchIcon,
        also: "servers lookups route",
      },
      { to: "/clash/services", label: "Services", icon: AppWindowIcon },
      { to: "/clash/rule-sets", label: "Rule sets", icon: LibraryIcon },
      { to: "/clash/lines", label: "Internet lines", icon: EthernetIcon },
      { to: "/clash/configs", label: "Configs", icon: FilesIcon },
      { to: "/clash/internal", label: "Internal network", icon: RouterIcon },
      { to: "/clash/logs", label: "Clash logs", icon: LogsIcon },
      { to: "/clash/settings", label: "Clash settings", icon: SettingsIcon },
    ],
  },
  {
    to: "/pihole",
    label: "Pi-hole",
    icon: ShieldIcon,
    pages: [
      {
        to: "/pihole/activity",
        label: "Activity",
        icon: ChartAreaIcon,
        also: "dns",
      },
      { to: "/pihole/queries", label: "Query log", icon: ScrollTextIcon },
      { to: "/pihole/lists", label: "Lists", icon: ListIcon, also: "block" },
      {
        to: "/pihole/domains",
        label: "Domains",
        icon: GlobeIcon,
        also: "blocked allowed",
      },
      { to: "/pihole/clients", label: "Clients and groups", icon: UsersIcon },
      { to: "/pihole/records", label: "Local records", icon: BookMarkedIcon },
      { to: "/pihole/dhcp", label: "DHCP", icon: NetworkIcon, also: "leases" },
      { to: "/pihole/internal", label: "Internal network", icon: RouterIcon },
      { to: "/pihole/logs", label: "Pi-hole logs", icon: LogsIcon },
      { to: "/pihole/tools", label: "Tools", icon: WrenchIcon },
      {
        to: "/pihole/settings",
        label: "Pi-hole settings",
        icon: SettingsIcon,
      },
    ],
  },
  {
    to: "/settings",
    label: "Settings",
    icon: SettingsIcon,
    pages: [
      { to: "/settings/passwords", label: "Passwords", icon: KeyRoundIcon },
      {
        to: "/settings/sign-in",
        label: "Sign-in",
        icon: LockIcon,
        also: "two-step browsers",
      },
      { to: "/settings/addresses", label: "Addresses", icon: NetworkIcon },
      {
        to: "/settings/remote",
        label: "Remote access",
        icon: GlobeIcon,
        also: "tunnel cloudflare",
      },
      { to: "/settings/containers", label: "Containers", icon: BoxIcon },
      { to: "/settings/updates", label: "Updates", icon: CloudDownIcon },
      { to: "/settings/backups", label: "Backups", icon: HistoryIcon },
    ],
  },
]

export const TABS: Place[] = [
  { to: "/", label: "Overview", icon: HomeDeviceIcon },
  ...SECTIONS,
]

export const sectionOf = (path: string) =>
  SECTIONS.find((s) => path === s.to || path.startsWith(`${s.to}/`))

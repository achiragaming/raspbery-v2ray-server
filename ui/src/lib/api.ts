import {
  keepPreviousData,
  QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query"
import { toast } from "sonner"
import type { Entry } from "@/lib/logs"
import { every } from "@/lib/stream"

export type Node = {
  name: string
  type: string
  server: string
  port: number
  uuid?: string
  password?: string
  servername?: string
  sni?: string
  "skip-cert-verify"?: boolean
  [key: string]: unknown
}
export type Rule = {
  kind: string
  value: string
  from: string
  target: string
  enabled: boolean
  note: string
}
export type GroupKind =
  | "fallback"
  | "url-test"
  | "load-balance"
  | "select"
  | "chain"
export type Group = {
  name: string
  kind: GroupKind
  members: string[]
  url: string
  strategy: string
  tolerance: number
}
export type RuleSet = {
  name: string
  url: string
  behavior: string
  format: string
  hours: number
}
export type RuleSetState = Record<
  string,
  { ruleCount: number; updatedAt: string }
>
export type Config = {
  name: string
  active: boolean
  nodes: string[]
  groups: Group[]
  rules: Rule[]
  default: string
  devices: { name: string; target: string }[]
}
export type Proxies = Record<
  string,
  {
    alive: boolean | null
    delay: number | null
    now: string | null
    pinned: string | null
  }
>
export type Connection = {
  id: string
  host: string | null
  port: string
  ip: string
  network: string
  source: string
  device: string | null
  rule: string
  value: string
  path: string[]
  down: number
  up: number
  start: string
}
export type Container = {
  name: string
  state: string
  health?: string | null
  started?: string
  version?: string | null
  task?: {
    text: string
    percent: number | null
    busy: boolean
    failed: boolean
  }
  error?: string
}
export type User = { ip: string; doing: string; down: number; up: number }
export type Place = {
  address: string
  /** Two letters. */
  country: string
  city: string
  provider: string
}
export type Overview = {
  /** What websites see, and what they would see without the VPN. */
  exit: { seen: Place | null; home: Place | null }
  internet: {
    slow: boolean
    silent: boolean
    /** Milliseconds, now and at a quiet moment. */
    ms: number | null
    usual: number | null
    since: number | null
    top: User[]
    culprit: {
      ip: string
      /** Goes after "is", such as "backing up to iCloud". */
      doing: string
      upload: boolean
      share: number
    } | null
  }
  clash: { up: boolean; version: string | null }
  active: string | null
  default: string
  nodes: { name: string; alive: boolean | null; history: number[] }[]
  connections: number
  down_total: number | null
  up_total: number | null
  pihole: {
    up: boolean
    queries: { total: number; blocked: number; percent_blocked: number } | null
    blocking: Blocking | null
  }
  containers: Container[]
  card: string
  sync_error: string | null
  events: { time: number; ok: boolean | null; text: string }[]
  problems: { hour: number; recent: { time: number; text: string }[] }
}
export type Blocking = { blocking: string; timer: number | null }
export type Routing = {
  nodes: Node[]
  groups: Group[]
  default: string
  /** Which way DNS lookups go. */
  dns: string
  rules: Rule[]
  rule_sets: RuleSet[]
  targets: string[]
  kinds: string[]
}
export type Protect = Record<
  | "approved_only"
  | "dns"
  | "ports"
  | "vpn_only"
  | "vpns"
  | "torrents"
  | "rebind"
  | "forget",
  boolean
>
export type Updates = {
  version: string
  latest: { version: string; notes: string; published: string } | null
  newer: boolean
  looking: boolean
  step: { text: string; percent: number | null } | null
  problem: string | null
  /** The network card that reaches the internet. */
  card: string
}
export type TwoFactor = {
  on: boolean
  /** Recovery codes that are left. */
  recovery: number | null
  /** Whether the dashboard has one. */
  password: boolean
}
export type Session = {
  id: string
  this: boolean
  /** Empty when it was opened by an older version. */
  browser: string
  /** Where from on the internet, or null at home. */
  from: string | null
  since: number
  seen: number
}
export type DeviceKind =
  | "phone"
  | "computer"
  | "tv"
  | "console"
  | "home"
  | "server"
  | "unknown"
export type About = {
  kind: DeviceKind
  /** Such as "Android phone". */
  what: string
  apps: string[]
  first: number
  last: number
  lookups: number
  /** The hardware address is made up, so it doesn't tell the maker. */
  private: boolean
}
export type Device = {
  about?: About
  /** Undecided ones are online. The computer this runs on always is. */
  access?: "approved" | "waiting" | "undecided" | "always"
  ip: string
  name?: string | null
  mac?: string
  vendor?: string
  seen?: number
  target?: string
  /** By Clash: no internet. */
  paused_until?: number
  /** By Pi-hole: no DNS. */
  dns_paused_until?: number
  /** Opens nothing but what its own rules allow. */
  sites_only?: boolean
  schedule?: { name: string; target: string }
  connections?: number
  down?: number
  up?: number
}
export type Schedule = {
  name: string
  devices: string[]
  target: string
  days: number[]
  start: string
  end: string
  enabled: boolean
}
export type DnsMode = "normal" | "off" | "only"
export type DeviceDns = {
  mode: DnsMode
  blocked: string[]
  allowed: string[]
  lists: { id: number; address: string; comment: string | null; on: boolean }[]
}
export type DeviceGroups = {
  groups: {
    id: number
    name: string
    /** Made by someone, the device's own, or the one for paused devices. */
    kind: "group" | "own" | "paused"
    enabled: boolean
    lists: {
      name: string
      address: string
      allows: boolean
      enabled: boolean
      domains: number
    }[]
    domains: {
      domain: string
      all: boolean
      allows: boolean
      enabled: boolean
    }[]
  }[]
  devices: Record<string, number[]>
}
export type DeviceQueries = {
  total: number
  blocked: number
  unique: number
  last: number
  points: { timestamp: number; total: number; blocked: number }[]
  sites: { name: string; count: number; blocked: number; last: number }[]
}
export type InternetLine = {
  name: string
  router: string
  delay: number | null
  error: string | null
  share: number
  /** Whether Clash picked it. Null when all lines are used at once. */
  used: boolean | null
  card?: string
  address?: string
}
export type Tunnel = {
  on: boolean
  /** On a domain of their own, instead of a random address. */
  own: boolean
  connected: boolean
  address: string | null
  problem: string | null
  /** What Cloudflare has to send visitors to. */
  target: string
  /** Whether the dashboard has one. */
  password: boolean
}
export type LineMode = "balance" | "sticky" | "fastest" | "backup"
export type Lines = {
  mode: LineMode
  /** The line that does everything in the backup mode. */
  first: string
  lines: InternetLine[]
}
export type Card = {
  name: string
  cable: boolean
  speed: number | null
  /** The router is on it. */
  main: boolean
  /** Only the devices are on it. */
  home: boolean
}
export type Seconds = [time: number, down: number, up: number][]
export type Live = {
  nodes: Record<string, Seconds>
  lines: Record<string, Seconds>
}
export type System = {
  router: string
  subnet: string
  pihole_ip: string
  clash_ip: string
  dhcp: boolean
  dns: string[]
  config: string
  default: string
  rules: { what: string; value: string; target: string }[]
}
export type Used = { name: string; down: number; up: number }
export type UsageFilter = { device?: string; node?: string; line?: string }
export type Usage = {
  points: { t: number; down: number; up: number }[]
  total: [number, number]
  devices: (Used & { ip: string })[]
  nodes: Used[]
  lines: Used[]
  sites: Used[]
  plan_used: number
  plan_since: number
  plan: { gb: number; day: number }
  history_days: number
}
export type SiteLookup = {
  host: string
  dns: { blocked: boolean; by: string | null } | null
  route: { rule: string; path: string } | null
  results: { node: string; ms?: number; error?: string }[]
}
export type ClashSettings = {
  dns: string[]
  health_url: string
  health_interval: number
  health_timeout: number
}
export type PiholeSettings = {
  dhcp_active: boolean
  dhcp_start: string
  dhcp_end: string
  dhcp_lease: string
  dhcp_domain: string
}
export type Settings = {
  clash: ClashSettings
  pihole: PiholeSettings
  subnet: string
  clash_ip: string
  pihole_ip: string
  drift: Record<string, Record<string, unknown>> | null
  drift_error: string | null
}
export type DnsGroup = {
  id: number
  name: string
  comment: string | null
  enabled: boolean
}
export type DomainRule = {
  id: number
  domain: string
  type: "allow" | "deny"
  kind: "exact" | "regex"
  comment: string | null
  groups: number[]
  enabled: boolean
}
export type DnsList = {
  id: number
  address: string
  type: "allow" | "block"
  comment: string | null
  groups: number[]
  enabled: boolean
  number: number
  date_updated: number
  status: number
}
export type DnsClient = {
  id: number
  client: string
  name: string | null
  comment: string | null
  groups: number[]
}
export type Lookup = {
  id: number
  time: number
  type: string
  status: string
  domain: string
  upstream: string | null
  reply: { type: string; time: number }
  client: { ip: string; name: string | null }
  cname: string | null
}
export type Setting = {
  description: string
  allowed: { item: string | number; description: string }[] | string | null
  type: string
  value: unknown
  default: unknown
  flags: { env_var: boolean }
}
export type Me = {
  setup: boolean
  signed_in: boolean
  open: boolean
  installed: boolean
}
export type Places = {
  web: string
  /** The card the dashboard is on, which can be any. */
  web_card: string
  pihole: string
  clash: string
  /** The devices' own card, and Clash's address at the router. Null when they share the router's. */
  home: { card: string; line: string; inner?: string } | null
}
export type Addresses = {
  now: Places
  /** What to start with on the router's card, and on one of their own. */
  suggested: { shared: Places; own: Places }
  machine: string
  subnet: string
  router: string
  router_subnet: string
  card: string
}
/** An internet line on another card, as it is saved. */
export type ExtraLine = {
  name: string
  card: string
  address: string
  router: string
}
export type Installation = {
  step: "new" | "download" | "started" | "ready"
  containers: (Container & { downloaded: boolean })[]
  addresses: Addresses
  dhcp: [start: string, end: string]
  servers: string[]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T = { ok: true; warning: string | null }>(
  path: string,
  method = "GET",
  body?: unknown
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        "x-dashboard": "1",
        ...(body !== undefined &&
          !(body instanceof FormData) && {
            "content-type": "application/json",
          }),
      },
      body:
        body === undefined || body instanceof FormData
          ? body
          : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, "Dashboard unreachable")
  }
  const data = await res.json().catch(() => null)
  if (res.status === 401)
    client.setQueryData<Me>(
      ["me"],
      (me) => me && { ...me, setup: false, signed_in: false }
    )
  if (!res.ok)
    throw new ApiError(
      res.status,
      data?.error ?? `Request failed (${res.status})`
    )
  return data as T
}

export const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 2000 } },
})

const get = <T>(path: string, refetchInterval?: number) =>
  queryOptions({
    queryKey: [path],
    queryFn: () => api<T>(`/${path}`),
    refetchInterval: refetchInterval && every(refetchInterval),
    meta: { every: refetchInterval },
    placeholderData: keepPreviousData,
  })

export const params = (
  values: Record<string, string | number | boolean | undefined>
) =>
  new URLSearchParams(
    Object.entries(values).flatMap(([k, v]) =>
      v === undefined || v === "" ? [] : [[k, String(v)]]
    )
  ).toString()

export const queries = {
  me: queryOptions({
    queryKey: ["me"],
    queryFn: () => api<Me>("/me"),
    staleTime: Infinity,
  }),
  addresses: get<Addresses>("addresses"),
  twoFactor: get<TwoFactor>("two-factor"),
  sessions: get<Session[]>("sessions"),
  updates: get<Updates>("updates?check=1", 2000),
  tunnel: get<Tunnel>("tunnel", 3000),
  install: get<Installation>("install", 1000),
  overview: get<Overview>("overview", 2000),
  routing: get<Routing>("routing"),
  configs: get<Config[]>("configs"),
  configFile: get<{ yaml: string }>("config-file"),
  proxies: get<Proxies>("proxies", 5000),
  ruleSets: get<RuleSetState>("rule-sets"),
  connections: get<{
    connections: Connection[]
    down_total: number
    up_total: number
  }>("connections", 2000),
  devices: get<{
    devices: Device[]
    targets: string[]
    schedules: Schedule[]
    ask_first: boolean
    protect: Protect
    error: string | null
  }>("devices", 5000),
  usage: (days: number, filter: UsageFilter = {}) =>
    get<Usage>(`usage?${params({ days, ...filter })}`, 10000),
  live: get<Live>("live", 2000),
  traffic: get<Seconds>("traffic", 2000),
  lines: get<Lines>("lines", 5000),
  cards: get<Card[]>("cards"),
  deviceDns: (ip: string) => get<DeviceDns>(`devices/${ip}/dns`),
  deviceGroups: get<DeviceGroups>("dns-groups", 30000),
  deviceQueries: (ip: string, days: number) =>
    get<DeviceQueries>(`devices/${ip}/queries?${params({ days })}`, 30000),
  system: get<System>("system"),
  settings: get<Settings>("settings"),
  backups: get<{ dashboard: number[]; pihole: number[] }>("backups"),
  listsUpdate: get<{ state: string }>("lists-update", 3000),
  // The stream extends a log, so asking for it again would only lose or repeat lines.
  logs: (name: string) => ({
    ...get<{ text: string }>(`containers/${name}/logs`, 3000),
    staleTime: Infinity,
  }),
  piholeLog: (file: string) => ({
    ...get<{ log: Entry[] }>(`pihole/logs/${file}`, 3000),
    staleTime: Infinity,
    placeholderData: undefined,
  }),
  pihole: <T>(path: string, refetchInterval?: number) =>
    get<T>(`pihole/${path}`, refetchInterval),
}

export type Action = {
  path: string
  method?: string
  body?: unknown
  done?: string
}

export function useAction() {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: ({ path, method = "POST", body }: Action) =>
      api(path, method, body),
    onSuccess: (data, { done }) => {
      if (data?.warning) toast.warning(data.warning)
      else if (done) toast.success(done)
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => askAgain(cache),
  })
}

/** After a change, everything on the page may be different. */
export const askAgain = (cache = client) =>
  cache.invalidateQueries({
    predicate: (q) => !/^me$|\/?logs(\/|$)/.test(String(q.queryKey[0])),
  })

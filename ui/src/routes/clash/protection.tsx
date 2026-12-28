import { useMutation } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import type { ComponentProps } from "react"
import { toast } from "sonner"
import { useConfirm } from "@/components/confirm"
import { isOnline, listed, nameOf } from "@/components/device-about"
import {
  BlockIcon,
  CableIcon,
  GlobeIcon,
  HistoryIcon,
  LockIcon,
  MonitorSmartphoneIcon,
  OctagonXIcon,
  RouterIcon,
  ShareIcon,
  ShieldIcon,
  TriangleAlertIcon,
  UsersIcon,
} from "@/components/icons"
import { Load, Panel } from "@/components/panel"
import { SwitchRow } from "@/components/switch-row"
import { Badge } from "@/components/ui/badge"
import {
  api,
  client,
  queries,
  useAction,
  type DnsList,
  type Protect,
} from "@/lib/api"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

/** Kept up to date by HaGeZi. */
const list = (name: string) =>
  `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/${name}.txt`
const LISTS = {
  dangerous: { comment: "Malware and scams", lists: [list("tif.medium")] },
  throwaway: {
    comment: "Throwaway addresses",
    lists: [list("spam-tlds-adblock")],
  },
  spying: {
    comment: "Devices reporting on you",
    lists: [
      "winoffice",
      "apple",
      "samsung",
      "xiaomi",
      "huawei",
      "oppo-realme",
      "vivo",
      "lgwebos",
      "roku",
      "amazon",
    ].map((maker) => list(`native.${maker}`)),
  },
}
type Lists = keyof typeof LISTS

const devicesLink = (
  <Link
    to="/clash/devices"
    className="text-foreground underline underline-offset-4"
  >
    Devices
  </Link>
)

/** Blocklists in Pi-hole that are switched on and off together. */
function useLists() {
  const query = queries.pihole<{ lists: DnsList[] }>("lists")
  const all = useQuery(query).data?.lists
  const change = useMutation({
    mutationFn: async ({ name, on }: { name: Lists; on: boolean }) => {
      const { comment, lists } = LISTS[name]
      const known = lists.filter((l) => all?.some((a) => a.address === l))
      const added = lists.filter((l) => !known.includes(l))
      const body = { type: "block", comment, groups: [0], enabled: on }
      // Pi-hole writes one change at a time.
      for (const address of known)
        await api(
          `/pihole/lists/${encodeURIComponent(address)}?type=block`,
          "PUT",
          body
        )
      if (on && added.length)
        await api("/pihole/lists?type=block", "POST", {
          ...body,
          address: added,
        })
      await api("/lists-update", "POST")
    },
    onSuccess: (_, { on }) =>
      toast.success(
        on
          ? "Downloading the list, it works in a minute"
          : "Those sites are no longer blocked"
      ),
    onError: (error) => toast.error(error.message),
    onSettled: () => client.invalidateQueries({ queryKey: query.queryKey }),
  })
  return {
    busy: !all || change.isPending,
    on: (name: Lists) =>
      LISTS[name].lists.every((l) =>
        all?.some((a) => a.address === l && a.enabled)
      ),
    set: (name: Lists) => (on: boolean) => change.mutate({ name, on }),
  }
}

type Row = ComponentProps<typeof SwitchRow>

function Protection() {
  const query = useQuery(queries.devices)
  const lists = useLists()
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  return (
    <Load query={query}>
      {({ protect, ask_first, devices }) => {
        const set = (change: Partial<Protect>, done: string) =>
          mutate({
            path: "/protect",
            method: "PUT",
            body: { ...protect, ...change },
            done,
          })
        const own = (key: keyof Protect, on: string, off: string) => ({
          on: protect[key],
          busy: isPending,
          onChange: (now: boolean) => set({ [key]: now }, now ? on : off),
        })
        const fromList = (name: Lists) => ({
          on: lists.on(name),
          busy: lists.busy,
          onChange: lists.set(name),
        })
        const others = devices.filter(
          (d) =>
            (d.access === "undecided" || d.access === "waiting") && isOnline(d)
        )
        const approvedOnly = async (on: boolean) => {
          if (
            on &&
            others.length > 0 &&
            !(await confirm({
              title: "Cut off devices you haven't approved?",
              body: `${listed(others.map(nameOf))} ${others.length === 1 ? "gets" : "get"} no internet until you approve ${others.length === 1 ? "it" : "them"} under Devices.`,
              action: "Cut them off",
            }))
          )
            return
          set(
            { approved_only: on },
            on ? "Only approved devices get online" : "Every device gets online"
          )
        }
        const forget = async (on: boolean) => {
          if (
            on &&
            !(await confirm({
              title: "Delete the history of visited sites?",
              body: "Everything before today is deleted now, and every day from now on. This can't be undone. How much data each device used is kept.",
              action: "Delete it",
            }))
          )
            return
          set(
            { forget: on },
            on ? "Visited sites are forgotten" : "Visited sites are kept"
          )
        }
        const sections: [title: string, rows: Row[]][] = [
          [
            "Hiding behind the VPN",
            [
              {
                icon: OctagonXIcon,
                title: "Kill switch",
                text: "Nothing leaves without the VPN. If it's down, the internet stops. What you set to Direct uses the VPN too.",
                ...own(
                  "vpn_only",
                  "Nothing leaves without the VPN",
                  "Direct connections are allowed"
                ),
              },
              {
                icon: GlobeIcon,
                title: "No way around Pi-hole",
                text: "Blocks other DNS servers, so blocked sites stay blocked. Phones with a private DNS server set need it switched to automatic.",
                ...own("dns", "Other DNS is blocked", "Other DNS is allowed"),
              },
              {
                icon: LockIcon,
                title: "No other VPNs or Tor",
                text: "Devices can't use their own to get around your rules. Yours on a phone or computer stops too, and so does Wi-Fi calling.",
                ...own(
                  "vpns",
                  "Other VPNs are blocked",
                  "Other VPNs are allowed"
                ),
              },
            ],
          ],
          [
            "Dangerous things",
            [
              {
                icon: ShieldIcon,
                title: "Block malware and scam sites",
                text: "Known sites that steal passwords or infect devices.",
                ...fromList("dangerous"),
              },
              {
                icon: TriangleAlertIcon,
                title: "Block throwaway addresses",
                text: "Endings such as .top and .zip that are mostly used for spam and scams. A few honest sites have them too.",
                ...fromList("throwaway"),
              },
              {
                icon: RouterIcon,
                title: "Websites can't reach into your home",
                text: "Stops a page you open from controlling your router, cameras and other devices.",
                ...own(
                  "rebind",
                  "Websites can't reach your devices",
                  "Websites are no longer checked"
                ),
              },
              {
                icon: ShareIcon,
                title: "Block torrents",
                text: "Stops most torrent apps by their sites and usual ports.",
                ...own(
                  "torrents",
                  "Torrents are blocked",
                  "Torrents are allowed"
                ),
              },
              {
                icon: CableIcon,
                title: "Block ports that worms use",
                text: "Telnet and Windows file sharing to the internet. At home they keep working.",
                ...own("ports", "Ports are blocked", "Ports are open"),
              },
            ],
          ],
          [
            "Traces",
            [
              {
                icon: MonitorSmartphoneIcon,
                title: "Stop devices reporting on you",
                text: "Blocks what Windows, iPhones, Android phones and smart TVs send their makers about how you use them.",
                ...fromList("spying"),
              },
              {
                icon: HistoryIcon,
                title: "Forget visited sites after a day",
                text: "Pi-hole and this dashboard delete which sites each device opened.",
                ...own("forget", "", ""),
                onChange: (on) => void forget(on),
              },
            ],
          ],
          [
            "Who gets online",
            [
              {
                icon: UsersIcon,
                title: "Ask before new devices get online",
                text: <>You approve each one under {devicesLink}.</>,
                on: ask_first,
                busy: isPending,
                onChange: (on) =>
                  mutate({
                    path: "/ask-first",
                    method: "PUT",
                    body: { on },
                    done: on
                      ? "New devices wait for you"
                      : "New devices get online",
                  }),
              },
              {
                icon: BlockIcon,
                title: "Only approved devices get online",
                text: (
                  <>
                    {others.length
                      ? `Here now and not approved: ${listed(others.map(nameOf))}.`
                      : "Whoever joins your Wi-Fi without you knowing gets nothing."}{" "}
                    You approve them under {devicesLink}.
                  </>
                ),
                ...own("approved_only", "", ""),
                onChange: (on) => void approvedOnly(on),
              },
            ],
          ],
        ]
        return sections.map(([title, rows]) => (
          <Panel
            key={title}
            title={title}
            detail={
              <Badge variant="secondary">
                {rows.filter((r) => r.on).length} of {rows.length} on
              </Badge>
            }
            flush
          >
            <ul className="divide-y border-t">
              {rows.map((row) => (
                <SwitchRow key={row.title} {...row} />
              ))}
            </ul>
          </Panel>
        ))
      }}
    </Load>
  )
}

export const Route = createFileRoute("/clash/protection")({
  loader: load([queries.devices, queries.pihole("lists")]),
  component: Protection,
})

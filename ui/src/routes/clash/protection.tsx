import { createFileRoute } from "@tanstack/react-router"
import type { ComponentProps } from "react"
import { useConfirm } from "@/components/confirm"
import { isOnline, nameOf } from "@/components/device-about"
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
import { Load, Page, Panel } from "@/components/panel"
import { useLists, type Lists } from "@/components/protection-lists"
import { SwitchRow } from "@/components/switch-row"
import { Badge } from "@/components/ui/badge"
import { queries, useAction, type Protect } from "@/lib/api"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

const listOf = (names: string[]) =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(names)

type Row = ComponentProps<typeof SwitchRow>

function Protection() {
  const query = useQuery(queries.devices)
  const lists = useLists()
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  return (
    <Page title="Protection">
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
          const unnamed = devices.filter((d) => !d.named && isOnline(d))
          const namedOnly = async (on: boolean) => {
            if (
              on &&
              unnamed.length > 0 &&
              !(await confirm({
                title: "Cut off devices you haven't named?",
                body: `${listOf(unnamed.map(nameOf))} ${unnamed.length === 1 ? "goes" : "go"} offline now. Name the ones you want to keep first.`,
                action: "Cut them off",
              }))
            )
              return
            set(
              { named_only: on },
              on ? "Only named devices get online" : "Every device gets online"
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
                  text: "You allow each one under Devices.",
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
                  title: "Only devices you named get online",
                  text: unnamed.length
                    ? `Online and not named by you: ${listOf(unnamed.map(nameOf))}.`
                    : "Whoever joins your Wi-Fi without you knowing gets nothing.",
                  ...own("named_only", "", ""),
                  onChange: (on) => void namedOnly(on),
                },
              ],
            ],
          ]
          return (
            <div className="columns-1 gap-5 lg:columns-2 [&>*]:mb-5 [&>*]:break-inside-avoid">
              {sections.map(([title, rows]) => (
                <Panel
                  key={title}
                  title={title}
                  actions={
                    <Badge
                      variant={rows.some((r) => r.on) ? "default" : "secondary"}
                    >
                      {rows.filter((r) => r.on).length} of {rows.length} on
                    </Badge>
                  }
                  flush
                >
                  <ul className="divide-y pb-2">
                    {rows.map((row) => (
                      <SwitchRow key={row.title} {...row} />
                    ))}
                  </ul>
                </Panel>
              ))}
            </div>
          )
        }}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/clash/protection")({
  loader: load([queries.devices, queries.pihole("lists")]),
  component: Protection,
})

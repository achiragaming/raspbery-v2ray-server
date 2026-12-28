import { createFileRoute } from "@tanstack/react-router"
import { useConfirm } from "@/components/confirm"
import { isOnline, nameOf } from "@/components/device-about"
import {
  BlockIcon,
  CableIcon,
  GlobeIcon,
  ShieldIcon,
  UsersIcon,
  type Icon,
} from "@/components/icons"
import { Load, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { queries, useAction, type DnsList, type Protect } from "@/lib/api"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

/** Sites that spread malware or steal passwords, kept up to date by HaGeZi. */
const DANGEROUS =
  "https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/tif.medium.txt"

const listOf = (names: string[]) =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(names)

function Row({
  icon: Icon,
  title,
  text,
  on,
  busy,
  onChange,
}: {
  icon: Icon
  title: string
  text: string
  on: boolean
  busy: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <li>
      <label className="flex items-center gap-4 px-6 py-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-background">
          <Icon className="size-5" />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-sm font-medium">{title}</span>
          <span className="text-[13px] text-pretty text-muted-foreground">
            {text}
          </span>
        </span>
        <Switch
          aria-label={title}
          checked={on}
          disabled={busy}
          onCheckedChange={onChange}
        />
      </label>
    </li>
  )
}

function Protection() {
  const query = useQuery(queries.devices)
  const lists = useQuery(queries.pihole<{ lists: DnsList[] }>("lists")).data
    ?.lists
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const dangerous = lists?.find((l) => l.address === DANGEROUS)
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
        const unnamed = devices.filter((d) => !d.named && isOnline(d))
        const active =
          [protect.named_only, protect.dns, protect.ports, ask_first].filter(
            Boolean
          ).length + (dangerous?.enabled ? 1 : 0)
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
        const block = (on: boolean) =>
          mutate(
            {
              path: dangerous
                ? `/pihole/lists/${encodeURIComponent(DANGEROUS)}?type=block`
                : "/pihole/lists?type=block",
              method: dangerous ? "PUT" : "POST",
              body: {
                address: DANGEROUS,
                type: "block",
                comment: "Malware and scams",
                groups: [0],
                enabled: on,
              },
              done: on
                ? "Downloading the list, it works in a minute"
                : "Dangerous sites are no longer blocked",
            },
            { onSuccess: () => mutate({ path: "/lists-update" }) }
          )
        return (
          <Panel
            title="Protection"
            detail={<Badge variant="secondary">{active} of 5 on</Badge>}
            flush
          >
            <ul className="divide-y border-t">
              <Row
                icon={ShieldIcon}
                title="Block malware and scam sites"
                text="Known sites that steal passwords or infect devices."
                on={!!dangerous?.enabled}
                busy={isPending || !lists}
                onChange={block}
              />
              <Row
                icon={UsersIcon}
                title="Ask before new devices get online"
                text="You allow each one under Devices."
                on={ask_first}
                busy={isPending}
                onChange={(on) =>
                  mutate({
                    path: "/ask-first",
                    method: "PUT",
                    body: { on },
                    done: on
                      ? "New devices wait for you"
                      : "New devices get online",
                  })
                }
              />
              <Row
                icon={BlockIcon}
                title="Only devices you named get online"
                text={
                  unnamed.length
                    ? `Online and not named by you: ${listOf(unnamed.map(nameOf))}.`
                    : "Whoever joins your Wi-Fi without you knowing gets nothing."
                }
                on={protect.named_only}
                busy={isPending}
                onChange={(on) => void namedOnly(on)}
              />
              <Row
                icon={GlobeIcon}
                title="No way around Pi-hole"
                text="Blocks other DNS servers, so blocked sites stay blocked. Phones with a private DNS server set need it switched to automatic."
                on={protect.dns}
                busy={isPending}
                onChange={(on) =>
                  set(
                    { dns: on },
                    on ? "Other DNS is blocked" : "Other DNS is allowed"
                  )
                }
              />
              <Row
                icon={CableIcon}
                title="Block ports that worms use"
                text="Telnet and Windows file sharing to the internet. At home they keep working."
                on={protect.ports}
                busy={isPending}
                onChange={(on) =>
                  set(
                    { ports: on },
                    on ? "Ports are blocked" : "Ports are open"
                  )
                }
              />
            </ul>
          </Panel>
        )
      }}
    </Load>
  )
}

export const Route = createFileRoute("/clash/protection")({
  loader: load([queries.devices, queries.pihole("lists")]),
  component: Protection,
})

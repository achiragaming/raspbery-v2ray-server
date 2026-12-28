import { useNavigate } from "@tanstack/react-router"
import { SearchIcon } from "@/components/icons"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { POWER, usePower } from "@/lib/power"
import { queries, useAction } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { targetName } from "@/lib/format"
import { cn } from "@/lib/utils"

const PAGES = [
  ["/", "Overview"],
  ["/clash/devices", "Devices"],
  ["/clash/protection", "Protection"],
  ["/common", "All devices"],
  ["/common/home", "Home network and DHCP"],
  ["/common/schedules", "Schedules"],
  ["/common/lookup", "Site lookup"],
  ["/common/system", "System config"],
  ["/clash", "Traffic"],
  ["/clash/diagram", "Config diagram"],
  ["/clash/rules", "Rules"],
  ["/clash/services", "Services"],
  ["/clash/groups", "Groups"],
  ["/clash/nodes", "Nodes"],
  ["/clash/rule-sets", "Rule sets"],
  ["/clash/dns", "DNS route and servers"],
  ["/clash/configs", "Configs"],
  ["/clash/connections", "Connections"],
  ["/clash/internal", "Internal network"],
  ["/clash/logs", "Clash logs"],
  ["/clash/lines", "Internet lines"],
  ["/clash/settings", "Clash settings"],
  ["/pihole", "DNS activity"],
  ["/pihole/devices", "DNS by device"],
  ["/pihole/queries", "Query log"],
  ["/pihole/internal", "Internal network of Pi-hole"],
  ["/pihole/logs", "Pi-hole logs"],
  ["/pihole/domains", "Blocked and allowed domains"],
  ["/pihole/lists", "Block lists"],
  ["/pihole/clients", "DNS clients and groups"],
  ["/pihole/records", "Local DNS records"],
  ["/pihole/dhcp", "DHCP leases"],
  ["/pihole/tools", "DNS tools"],
  ["/pihole/settings", "Pi-hole settings"],
  ["/settings", "Passwords"],
  ["/settings/sign-in", "Two-step sign-in and browsers"],
  ["/settings/addresses", "Dashboard address"],
  ["/settings/containers", "Containers"],
  ["/settings/remote", "Remote access"],
  ["/settings/updates", "Updates"],
  ["/settings/backups", "Backups"],
] as const

type Item = { group: string; label: string; run: () => void }

function Search({ close }: { close: () => void }) {
  const [text, setText] = useState("")
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const navigate = useNavigate()
  const { mutate } = useAction()
  const power = usePower()
  const routing = useQuery(queries.routing).data
  const devices = useQuery(queries.devices).data
  const items: Item[] = [
    ...PAGES.map(([to, label]) => ({
      group: "Page",
      label,
      run: () => void navigate({ to }),
    })),
    {
      group: "Action",
      label: "Pause blocking for 5 minutes",
      run: () =>
        mutate({
          path: "/pihole/dns/blocking",
          body: { blocking: false, timer: 300 },
          done: "Blocking paused",
        }),
    },
    {
      group: "Action",
      label: "Resume blocking",
      run: () =>
        mutate({
          path: "/pihole/dns/blocking",
          body: { blocking: true, timer: null },
          done: "Blocking resumed",
        }),
    },
    {
      group: "Action",
      label: "Close all connections",
      run: () =>
        mutate({
          path: "/connections",
          method: "DELETE",
          done: "Connections closed",
        }),
    },
    {
      group: "Action",
      label: "Update block lists",
      run: () => mutate({ path: "/lists-update", done: "Updating lists" }),
    },
    ...(["reboot", "poweroff"] as const).map((action) => ({
      group: "Action",
      label: POWER[action].title.replace("?", ""),
      run: () => void power(action),
    })),
    ...(routing?.targets ?? [])
      .filter((t) => t !== "REJECT" && t !== routing?.default)
      .map((target) => ({
        group: "Default route",
        label: targetName(target),
        run: () =>
          mutate({
            path: "/default",
            body: { target },
            done: `Default route is ${targetName(target)}`,
          }),
      })),
    ...(devices?.devices ?? []).flatMap((d) => {
      const name = d.name || d.ip
      const pause = (minutes: number, done: string) => () =>
        mutate({ path: `/devices/${d.ip}/pause`, body: { minutes }, done })
      return [
        {
          group: "Device",
          label: `Sites of ${name}`,
          run: () =>
            void navigate({ to: "/pihole/devices/$ip", params: { ip: d.ip } }),
        },
        d.paused_until
          ? {
              group: "Device",
              label: `Resume ${name}`,
              run: pause(0, `${name} resumed`),
            }
          : {
              group: "Device",
              label: `Pause ${name} for 1 hour`,
              run: pause(60, `${name} paused`),
            },
      ]
    }),
  ]
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const found = items.filter((i) =>
    words.every((w) => `${i.group} ${i.label}`.toLowerCase().includes(w))
  )
  const go = (to: number) => {
    const next = (to + found.length) % Math.max(found.length, 1)
    setAt(next)
    list.current?.children[next]?.scrollIntoView({ block: "nearest" })
  }
  const run = (item?: Item) => {
    if (!item) return
    close()
    item.run()
  }
  return (
    <>
      <input
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="palette"
        aria-activedescendant={found[at] && `palette-${at}`}
        aria-label="Search"
        placeholder="Search"
        className="h-12 w-full border-b bg-transparent px-4 text-sm outline-none placeholder:text-muted-foreground"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setAt(0)
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") go(at + 1)
          else if (e.key === "ArrowUp") go(at - 1)
          else if (e.key === "Enter") run(found[at])
          else return
          e.preventDefault()
        }}
      />
      <ul
        id="palette"
        role="listbox"
        aria-label="Results"
        ref={list}
        className="h-80 overflow-y-auto p-1.5"
      >
        {found.map((item, i) => (
          <li
            key={`${item.group}-${item.label}-${i}`}
            id={`palette-${i}`}
            role="option"
            aria-selected={i === at}
            onMouseMove={() => i !== at && setAt(i)}
            onClick={() => run(item)}
            className={cn(
              "flex h-9 cursor-pointer items-center justify-between gap-4 rounded-lg px-3 text-sm",
              i === at && "bg-primary text-primary-foreground"
            )}
          >
            <span className="truncate">{item.label}</span>
            <span
              className={cn(
                "shrink-0 text-[13px]",
                i === at ? "opacity-70" : "text-muted-foreground"
              )}
            >
              {item.group}
            </span>
          </li>
        ))}
        {!found.length && (
          <li className="py-10 text-center text-sm text-muted-foreground">
            No matches
          </li>
        )}
      </ul>
    </>
  )
}

export function Palette() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      setOpen((o) => !o)
    }
    addEventListener("keydown", press)
    return () => removeEventListener("keydown", press)
  }, [])
  return (
    <>
      <Button
        variant="outline"
        className="mr-1 w-52 justify-between text-muted-foreground max-lg:hidden"
        onClick={() => setOpen(true)}
      >
        <span className="flex items-center gap-2 font-normal">
          <SearchIcon className="size-3.5" />
          Search
        </span>
        <kbd className="font-sans text-xs">Ctrl K</kbd>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        aria-label="Search"
        onClick={() => setOpen(true)}
      >
        <SearchIcon />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-[20%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-lg"
        >
          <DialogTitle className="sr-only">Search</DialogTitle>
          <Search close={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

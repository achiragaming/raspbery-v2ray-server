import { useNavigate } from "@tanstack/react-router"
import { SearchIcon } from "@/components/icons"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Caret } from "@/components/ui/caret"
import { Glide } from "@/components/ui/glide"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { POWER, usePower } from "@/lib/power"
import { queries, useAction } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { targetName } from "@/lib/format"
import { SECTIONS } from "@/lib/nav"

const PAGES = [
  { to: "/", label: "Overview", group: "Page", also: "home" },
  ...SECTIONS.flatMap((s) => [
    { to: s.to, label: s.label, group: "Page", also: "" },
    ...s.pages.map((p) => ({
      to: p.to,
      label: p.label,
      group: s.label,
      also: p.also ?? "",
    })),
  ]),
]

type Item = { group: string; label: string; also?: string; run: () => void }

function Search({ close }: { close: () => void }) {
  const [text, setText] = useState("")
  const [at, setAt] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const { mutate } = useAction()
  const power = usePower()
  const routing = useQuery(queries.routing).data
  const devices = useQuery(queries.devices).data
  const items: Item[] = [
    ...PAGES.map(({ to, ...page }) => ({
      ...page,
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
          label: name,
          run: () =>
            void navigate({ to: "/common/devices/$ip", params: { ip: d.ip } }),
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
    words.every((w) =>
      `${i.group} ${i.label} ${i.also ?? ""}`.toLowerCase().includes(w)
    )
  )
  const go = (to: number) => {
    const next = (to + found.length) % Math.max(found.length, 1)
    setAt(next)
    document
      .getElementById(`palette-${next}`)
      ?.scrollIntoView({ block: "nearest" })
  }
  const run = (item?: Item) => {
    if (!item) return
    close()
    item.run()
  }
  return (
    <>
      <div className="relative flex items-center gap-3 border-b pl-5">
        <SearchIcon className="size-5 shrink-0 text-muted-foreground" />
        <input
          ref={field}
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette"
          aria-activedescendant={found[at] && `palette-${at}`}
          aria-label="Search"
          placeholder="Search"
          className="h-16 min-w-0 flex-1 bg-transparent pr-5 text-base outline-none placeholder:text-muted-foreground"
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
        <Caret field={field} />
      </div>
      <ul
        id="palette"
        role="listbox"
        aria-label="Results"
        ref={list}
        className="relative isolate h-96 overflow-y-auto p-2"
      >
        <li role="presentation">
          <Glide
            on="[aria-selected=true]"
            className="-z-10 rounded-full bg-accent"
          />
        </li>
        {found.map((item, i) => (
          <li
            key={`${item.group}-${item.label}-${i}`}
            id={`palette-${i}`}
            role="option"
            aria-selected={i === at}
            onMouseMove={() => i !== at && setAt(i)}
            onClick={() => run(item)}
            className="flex h-11 cursor-pointer items-center justify-between gap-4 rounded-full px-4 text-sm"
          >
            <span className="truncate">{item.label}</span>
            <span className="shrink-0 text-[13px] text-muted-foreground">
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
        variant="ghost"
        size="icon"
        aria-label="Search"
        title="Search (Ctrl K)"
        onClick={() => setOpen(true)}
      >
        <SearchIcon />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="gap-0 overflow-hidden p-0 sm:top-[14%] sm:max-w-xl sm:translate-y-0"
        >
          <DialogTitle className="sr-only">Search</DialogTitle>
          <Search close={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

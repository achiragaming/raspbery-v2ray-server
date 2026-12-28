import { useState } from "react"
import { nameOf } from "@/components/device-about"
import { BlockIcon, LockIcon, PlusIcon, XIcon } from "@/components/icons"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Load, Panel } from "@/components/panel"
import { SwitchRow } from "@/components/switch-row"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  queries,
  useAction,
  type Device,
  type Routing,
  type Rule,
} from "@/lib/api"
import { targetName } from "@/lib/format"
import { useQuery } from "@/lib/query"
import { KINDS } from "@/lib/rules"
import { siteOf, useRuleChange, without, withRule } from "@/lib/site-rule"

/** What people most often want to keep off a device, with the list that knows its addresses. */
const APPS: [name: string, list: string][] = [
  ["YouTube", "youtube"],
  ["TikTok", "tiktok"],
  ["Facebook", "facebook"],
  ["Instagram", "instagram"],
  ["WhatsApp", "whatsapp"],
  ["Snapchat", "snap"],
  ["Telegram", "telegram"],
  ["Discord", "discord"],
  ["X", "twitter"],
  ["Reddit", "reddit"],
  ["All social media", "category-social-media-!cn"],
  ["Netflix", "netflix"],
  ["Spotify", "spotify"],
  ["Steam", "steam"],
  ["Roblox", "roblox"],
  ["All games", "category-games"],
  ["AI chats", "category-ai-chat-!cn"],
  ["Adult sites", "category-porn"],
  ["Ads", "category-ads-all"],
  ["Other VPNs", "category-vpnservices"],
]
const NAMES = new Map(APPS.map(([name, list]) => [list, name]))

function shown({ kind, value }: Rule): [name: string, what: string] {
  switch (kind) {
    case "GEOSITE":
      return [NAMES.get(value) ?? value, "App"]
    case "DOMAIN-SUFFIX":
      return [value, "Website"]
    case "DOMAIN-KEYWORD":
      return [value, "Every address with this word"]
    default:
      return [value.replace(/\/32$/, ""), KINDS[kind]?.[0] ?? kind]
  }
}

function Add({ device: d, routing }: { device: Device; routing: Routing }) {
  const [target, setTarget] = useState("REJECT")
  const [typed, setTyped] = useState("")
  const { mutate } = useRuleChange()
  const site = siteOf(typed)
  return (
    <form
      className="flex flex-wrap gap-2 px-6 pb-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!site) return
        setTyped("")
        mutate(
          {
            change: (rules) => withRule(rules, { ...site, from: d.ip, target }),
            done: `${site.value}: ${targetName(target)} on ${nameOf(d)}`,
          },
          { onError: () => setTyped((now) => now || typed) }
        )
      }}
    >
      <Input
        aria-label="Website"
        className="min-w-0 flex-1 basis-56"
        placeholder="tiktok.com"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <OptionSelect
        label="What happens to it"
        className="w-36"
        value={target}
        onChange={setTarget}
        options={targetOptions(routing.targets)}
      />
      <Button type="submit" disabled={!site}>
        <PlusIcon />
        Add
      </Button>
    </form>
  )
}

/** What this device may open. All of it is kept as rules. */
export function DeviceSites({ device: d }: { device: Device }) {
  const query = useQuery(queries.routing)
  const { mutate, isPending } = useAction()
  const rules = useRuleChange()
  const save = (change: (rules: Rule[]) => Rule[], done: string) =>
    rules.mutate({ change, done })
  return (
    <Load query={query}>
      {(routing) => {
        const { targets } = routing
        const own = routing.rules.filter((r) => r.from === d.ip && r.enabled)
        const blocked = own.filter((r) => r.target === "REJECT").length
        return (
          <>
            <Panel
              title="Websites and apps"
              detail={blocked ? `${blocked} blocked` : undefined}
              flush
            >
              <Add device={d} routing={routing} />
              {own.length > 0 && (
                <ul className="divide-y border-t">
                  {own.map((r) => {
                    const [name, what] = shown(r)
                    return (
                      <li
                        key={`${r.kind} ${r.value}`}
                        className="flex min-h-14 items-center gap-3 px-6 py-2 text-sm"
                      >
                        <span className="grid min-w-0 flex-1">
                          <span className="truncate font-medium">{name}</span>
                          <span className="truncate text-[13px] text-muted-foreground">
                            {what}
                          </span>
                        </span>
                        <OptionSelect
                          label={`What happens to ${name}`}
                          className="w-36"
                          value={r.target}
                          options={targetOptions(targets)}
                          onChange={(target) =>
                            save(
                              (all) =>
                                all.map((o) =>
                                  o.kind === r.kind &&
                                  o.value === r.value &&
                                  o.from === r.from
                                    ? { ...o, target }
                                    : o
                                ),
                              `${name}: ${targetName(target)} on ${nameOf(d)}`
                            )
                          }
                        />
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${name}`}
                          title="Remove"
                          onClick={() =>
                            save(
                              (all) => without(all, r),
                              `${name} was removed`
                            )
                          }
                        >
                          <XIcon />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}
              <div className="flex flex-wrap gap-2 border-t px-6 py-4">
                {APPS.map(([name, list]) => {
                  const rule = {
                    kind: "GEOSITE",
                    value: list,
                    from: d.ip,
                    target: "REJECT",
                  }
                  const on = own.some(
                    (r) =>
                      r.kind === "GEOSITE" &&
                      r.value === list &&
                      r.target === "REJECT"
                  )
                  return (
                    <Button
                      key={list}
                      size="sm"
                      variant={on ? "destructive" : "outline"}
                      aria-pressed={on}
                      onClick={() =>
                        save(
                          (all) =>
                            on ? without(all, rule) : withRule(all, rule),
                          `${name}: ${on ? "allowed" : "blocked"} on ${nameOf(d)}`
                        )
                      }
                    >
                      {on && <BlockIcon />}
                      {name}
                    </Button>
                  )
                })}
              </div>
            </Panel>
            <Panel flush>
              <ul>
                <SwitchRow
                  icon={LockIcon}
                  title="Only the websites above"
                  text="Everything that isn't listed with a way out is blocked on this device. Many sites load parts from other addresses, which need adding too."
                  on={!!d.sites_only}
                  busy={isPending}
                  onChange={(on) =>
                    mutate({
                      path: `/devices/${d.ip}/sites-only`,
                      method: "PUT",
                      body: { on },
                      done: on
                        ? `${nameOf(d)} opens only its own websites`
                        : `${nameOf(d)} opens everything again`,
                    })
                  }
                />
              </ul>
            </Panel>
          </>
        )
      }}
    </Load>
  )
}

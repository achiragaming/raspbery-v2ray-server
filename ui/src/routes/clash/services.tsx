import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useState } from "react"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Blank, Load, Page, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { queries, useAction, type Routing } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { targetName } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Names on the left, their GeoSite category on the right. */
const SERVICES: Record<string, [name: string, category: string][]> = {
  Video: [
    ["YouTube", "youtube"],
    ["Netflix", "netflix"],
    ["Prime Video", "primevideo"],
    ["Disney+", "disney"],
    ["Twitch", "twitch"],
    ["TikTok", "tiktok"],
  ],
  Music: [
    ["Spotify", "spotify"],
    ["Deezer", "deezer"],
    ["SoundCloud", "soundcloud"],
  ],
  Social: [
    ["Facebook", "facebook"],
    ["Instagram", "instagram"],
    ["WhatsApp", "whatsapp"],
    ["Telegram", "telegram"],
    ["Discord", "discord"],
    ["X", "twitter"],
    ["Reddit", "reddit"],
  ],
  Games: [
    ["Steam", "steam"],
    ["Epic Games", "epicgames"],
    ["PlayStation", "playstation"],
    ["Xbox", "xbox"],
    ["Riot Games", "riot"],
    ["Roblox", "roblox"],
  ],
  AI: [
    ["ChatGPT", "openai"],
    ["Claude", "anthropic"],
    ["Gemini", "google-gemini"],
  ],
  Work: [
    ["GitHub", "github"],
    ["Docker", "docker"],
    ["Google", "google"],
    ["Microsoft", "microsoft"],
    ["Apple", "apple"],
    ["Cloudflare", "cloudflare"],
    ["Zoom", "zoom"],
  ],
  Filters: [
    ["Ads", "category-ads-all"],
    ["Adult sites", "category-porn"],
  ],
}
const NONE = "DEFAULT"

function Table({ routing, search }: { routing: Routing; search: string }) {
  const { mutate, isPending } = useAction()
  const rule = (category: string) =>
    routing.rules.find(
      (r) =>
        r.kind === "GEOSITE" && r.value === category && !r.from && r.enabled
    )
  const set = (name: string, category: string, target: string) => {
    const others = routing.rules.filter(
      (r) => r.kind !== "GEOSITE" || r.value !== category || r.from
    )
    const own = {
      kind: "GEOSITE",
      value: category,
      from: "",
      target,
      enabled: true,
      note: name,
    }
    mutate({
      path: "/rules",
      method: "PUT",
      body: target === NONE ? others : [own, ...others],
      done: `${name}: ${targetName(target)}`,
    })
  }
  const shown = Object.entries(SERVICES)
    .map(
      ([group, list]) =>
        [
          group,
          list.filter(([name]) =>
            name.toLowerCase().includes(search.trim().toLowerCase())
          ),
        ] as const
    )
    .filter(([, list]) => list.length)
  if (!shown.length) return <Blank>No matches</Blank>
  return (
    <div className="columns-1 gap-5 md:columns-2 xl:columns-3 [&>*]:mb-5 [&>*]:break-inside-avoid">
      {shown.map(([group, list]) => {
        const own = list.filter(([, category]) => rule(category)).length
        return (
          <Panel
            key={group}
            title={group}
            actions={own > 0 && <Badge>{own} changed</Badge>}
            flush
          >
            <ul className="grid gap-1 px-6 pb-5">
              {list.map(([name, category]) => (
                <li
                  key={category}
                  className="flex h-13 items-center gap-3 text-sm"
                >
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {name}
                  </span>
                  <OptionSelect
                    label={`Route for ${name}`}
                    className={cn(
                      "w-36",
                      rule(category)
                        ? "border-transparent bg-lime-soft text-lime-text"
                        : "text-muted-foreground"
                    )}
                    disabled={isPending}
                    value={rule(category)?.target ?? NONE}
                    options={targetOptions([NONE, ...routing.targets])}
                    onChange={(target) => set(name, category, target)}
                  />
                </li>
              ))}
            </ul>
          </Panel>
        )
      })}
    </div>
  )
}

function Services() {
  const query = useQuery(queries.routing)
  const [search, setSearch] = useState("")
  return (
    <Page
      title="Services"
      actions={
        <Input
          type="search"
          className="w-56"
          placeholder="YouTube"
          aria-label="Find a service"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      }
    >
      <Load query={query}>{(r) => <Table routing={r} search={search} />}</Load>
    </Page>
  )
}

export const Route = createFileRoute("/clash/services")({
  loader: load([queries.routing]),
  component: Services,
})

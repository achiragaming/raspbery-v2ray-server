import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { OptionSelect, targetOptions } from "@/components/option-select"
import { Blank, Load, Panel } from "@/components/panel"
import { Input } from "@/components/ui/input"
import { queries, useAction, type Routing } from "@/lib/api"
import { targetName } from "@/lib/format"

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
  return shown.map(([group, list]) => (
    <section key={group} className="border-b last:border-b-0">
      <h3 className="px-6 pt-4 pb-1 text-[13px] text-muted-foreground">
        {group}
      </h3>
      <ul className="grid gap-x-8 px-6 pb-3 lg:grid-cols-2">
        {list.map(([name, category]) => (
          <li
            key={category}
            className="flex h-12 items-center justify-between gap-4 text-sm"
          >
            {name}
            <OptionSelect
              label={`Route for ${name}`}
              className="w-40"
              disabled={isPending}
              value={rule(category)?.target ?? NONE}
              options={targetOptions([NONE, ...routing.targets])}
              onChange={(target) => set(name, category, target)}
            />
          </li>
        ))}
      </ul>
    </section>
  ))
}

function Services() {
  const query = useQuery(queries.routing)
  const [search, setSearch] = useState("")
  return (
    <Panel
      title="Services"
      flush
      actions={
        <Input
          className="w-48"
          placeholder="Filter"
          aria-label="Filter services"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      }
    >
      <Load query={query}>{(r) => <Table routing={r} search={search} />}</Load>
    </Panel>
  )
}

export const Route = createFileRoute("/clash/services")({
  loader: load([queries.routing]),
  component: Services,
})

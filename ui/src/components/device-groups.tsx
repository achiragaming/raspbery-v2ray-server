import { useState } from "react"
import { FormDialog } from "@/components/form"
import { Blank, Load, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { queries, type DeviceGroups as All } from "@/lib/api"
import { count } from "@/lib/format"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

type Group = All["groups"][number]

const label = (g: Group) =>
  ({ group: g.name, own: "Only this device", paused: "Paused" })[g.kind]
const groupsOf = (all: All, ip: string) => {
  const ids = all.devices[ip] ?? [0]
  return all.groups.filter((g) => ids.includes(g.id))
}

export function useGroupsOf() {
  const { data } = useQuery(queries.deviceGroups)
  return (ip: string) =>
    data && (groupsOf(data, ip).map(label).join(", ") || "No group")
}

function Rules({ group }: { group: Group }) {
  const rows = [
    ...group.lists.map((l) => ({
      ...l,
      key: `${l.allows}${l.address}`,
      title: l.address,
      detail: `${count(l.domains)} domains`,
    })),
    ...group.domains.map((d) => ({
      ...d,
      key: `${d.allows}${d.domain}`,
      name: d.all ? "Everything" : d.domain,
      title: d.domain,
      detail: "",
    })),
  ]
  if (!rows.length)
    return <p className="pb-4 text-sm text-muted-foreground">No rules</p>
  return (
    <ul className="grid max-h-80 grid-cols-1 gap-2.5 overflow-y-auto pb-4 text-sm">
      {rows.map((r) => (
        <li
          key={r.key}
          className={cn(
            "flex items-baseline gap-3",
            !(r.enabled && group.enabled) && "opacity-50"
          )}
        >
          <span className="w-12 shrink-0 text-muted-foreground">
            {r.allows ? "Allow" : "Block"}
          </span>
          <span className="min-w-0 flex-1 truncate" title={r.title}>
            {r.name}
          </span>
          <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
            {r.enabled ? r.detail : "Off"}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The Pi-hole groups a device is in, with everything they block and allow. */
export function DeviceGroups({ ip, paused }: { ip: string; paused: boolean }) {
  const query = useQuery(queries.deviceGroups)
  const [changing, setChanging] = useState(false)
  return (
    <Panel
      title="Groups"
      flush
      actions={
        <Button
          variant="outline"
          size="sm"
          disabled={!query.data || paused}
          onClick={() => setChanging(true)}
        >
          Change
        </Button>
      }
    >
      <Load query={query}>
        {(all) => {
          const mine = groupsOf(all, ip)
          return mine.length ? (
            <div className="divide-y border-t">
              {mine.map((g) => (
                <section key={g.id} className="px-6">
                  <h3 className="flex h-12 items-center gap-2 text-sm font-medium">
                    <span className="truncate">{label(g)}</span>
                    {!g.enabled && (
                      <span className="font-normal text-muted-foreground">
                        Off
                      </span>
                    )}
                  </h3>
                  <Rules group={g} />
                </section>
              ))}
            </div>
          ) : (
            <Blank>In no group, so nothing is blocked</Blank>
          )
        }}
      </Load>
      {query.data && (
        <FormDialog
          title="Groups"
          action="Save"
          open={changing}
          onOpenChange={setChanging}
          submit={(data) => ({
            path: `/devices/${ip}/groups`,
            method: "PUT",
            body: { groups: data.getAll("groups").map(Number) },
            done: "Saved",
          })}
        >
          <div className="grid gap-2">
            {query.data.groups
              .filter((g) => g.kind === "group")
              .map((g) => (
                <label key={g.id} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    name="groups"
                    value={String(g.id)}
                    defaultChecked={groupsOf(query.data, ip).includes(g)}
                  />
                  {g.name}
                </label>
              ))}
          </div>
        </FormDialog>
      )}
    </Panel>
  )
}

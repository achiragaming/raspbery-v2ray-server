import { useQuery } from "@tanstack/react-query"
import { Checkbox } from "@/components/ui/checkbox"
import { queries, type DnsGroup } from "@/lib/api"

export const dnsGroups = queries.pihole<{ groups: DnsGroup[] }>("groups")

export function useGroupNames() {
  const { data } = useQuery(dnsGroups)
  return (ids: number[]) =>
    ids
      .map((id) => data?.groups.find((g) => g.id === id)?.name ?? `#${id}`)
      .join(", ")
}

/** Submits the checked groups under the name `groups`. */
export function GroupPicker({ selected }: { selected: number[] }) {
  const { data } = useQuery(dnsGroups)
  return (
    <div className="grid gap-2">
      {data?.groups.map((g) => (
        <label key={g.id} className="flex items-center gap-2 text-sm">
          <Checkbox
            name="groups"
            value={String(g.id)}
            defaultChecked={selected.includes(g.id)}
          />
          {g.name}
        </label>
      ))}
    </div>
  )
}

export const pickedGroups = (data: FormData) =>
  data.getAll("groups").map(Number)

import { CheckChip } from "@/components/ui/checkbox"
import { queries, type DnsGroup } from "@/lib/api"
import { useQuery } from "@/lib/query"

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
    <div className="flex flex-wrap gap-2">
      {data?.groups.map((g) => (
        <CheckChip
          key={g.id}
          name="groups"
          value={String(g.id)}
          defaultChecked={selected.includes(g.id)}
        >
          {g.name}
        </CheckChip>
      ))}
    </div>
  )
}

export const pickedGroups = (data: FormData) =>
  data.getAll("groups").map(Number)

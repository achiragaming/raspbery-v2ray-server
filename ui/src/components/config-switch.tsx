import { OptionSelect } from "@/components/option-select"
import { queries, useAction } from "@/lib/api"
import { useQuery } from "@/lib/query"

/** Picks the config that nodes, groups and rules belong to. */
export function ConfigSwitch({ className }: { className?: string }) {
  const configs = useQuery(queries.configs).data ?? []
  const { mutate, isPending } = useAction()
  return (
    <OptionSelect
      label="Config"
      className={className}
      disabled={isPending}
      value={configs.find((c) => c.active)?.name ?? ""}
      options={configs.map((c) => ({ value: c.name, label: c.name }))}
      onChange={(name) =>
        mutate({
          path: `/configs/${encodeURIComponent(name)}/use`,
          done: `Switched to ${name}`,
        })
      }
    />
  )
}

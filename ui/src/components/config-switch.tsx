import { useQuery } from "@tanstack/react-query"
import { OptionSelect } from "@/components/option-select"
import { queries, useAction } from "@/lib/api"

/** Picks the config that everything below it in the navigation belongs to. */
export function ConfigSwitch() {
  const configs = useQuery(queries.configs).data ?? []
  const { mutate, isPending } = useAction()
  return (
    <div className="-mx-3 grid gap-2">
      <span className="px-3">Config</span>
      <OptionSelect
        label="Config"
        className="w-full text-foreground"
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
    </div>
  )
}

import { useQuery } from "@tanstack/react-query"
import { useCallback } from "react"
import { queries, useAction } from "@/lib/api"
import { targetName } from "@/lib/format"

const isAddress = (host: string) => /^\d+(\.\d+){3}$/.test(host)

/** Menu items that send a site one way from now on, with a rule on top of the active config. */
export function useSiteRule() {
  const rules = useQuery(queries.routing).data?.rules
  const { mutate } = useAction()
  return useCallback(
    (host: string) =>
      [
        ["VPN", "Always use the VPN"],
        ["DIRECT", "Always go direct"],
        ["REJECT", "Block"],
      ].map(([target, label]) => ({
        label,
        disabled: !rules,
        run: () => {
          const where = isAddress(host)
            ? { kind: "IP-CIDR", value: `${host}/32` }
            : { kind: "DOMAIN-SUFFIX", value: host }
          const others = rules!.filter(
            (r) => r.kind !== where.kind || r.value !== where.value || r.from
          )
          mutate({
            path: "/rules",
            method: "PUT",
            body: [
              { ...where, from: "", target, enabled: true, note: "" },
              ...others,
            ],
            done: `${host}: ${targetName(target)}`,
          })
        },
      })),
    [rules, mutate]
  )
}

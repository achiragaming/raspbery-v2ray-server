import { queries } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { useCallback } from "react"

export type Use = "tunnel" | "lists" | "dns" | "rules"

export const USES: Record<Use, string> = {
  tunnel: "Cloudflare tunnel",
  lists: "Block lists and updates",
  dns: "DNS lookups",
  rules: "Rule sets and updates",
}

/** What Pi-hole and Clash go to the internet for themselves. Null for what a device does. */
export function useInternal() {
  const system = useQuery(queries.system).data
  return useCallback(
    (who: string | null | undefined, target: string): Use | null => {
      if (who === "Pi-hole")
        return /argotunnel|trycloudflare|:7844$/.test(target)
          ? "tunnel"
          : "lists"
      if (who !== "Clash") return null
      const host = target.replace(/:\d+$/, "")
      return system?.rules.some(
        (r) => r.what === "DNS server" && r.value.replace("/32", "") === host
      )
        ? "dns"
        : "rules"
    },
    [system]
  )
}

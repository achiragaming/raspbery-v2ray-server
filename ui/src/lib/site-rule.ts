import { useMutation } from "@tanstack/react-query"
import { useCallback } from "react"
import { toast } from "sonner"
import { api, askAgain, type Routing, type Rule } from "@/lib/api"
import { targetName } from "@/lib/format"

const isAddress = (host: string) => /^\d+(\.\d+){3}$/.test(host)

/** What someone typed or pasted: a link, a site, an address, or just a word. */
export function siteOf(typed: string): Pick<Rule, "kind" | "value"> | null {
  const host = typed
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/?#:].*$/, "")
    .replace(/^(\*\.|www\.)+/, "")
    .replace(/\.+$/, "")
  if (!host || !/^[\p{L}\p{N}._-]+$/u.test(host)) return null
  if (isAddress(host)) return { kind: "IP-CIDR", value: `${host}/32` }
  return {
    kind: host.includes(".") ? "DOMAIN-SUFFIX" : "DOMAIN-KEYWORD",
    value: host,
  }
}

/** A rule on top of the others, in place of an earlier one for the same thing. */
export function withRule(
  rules: Rule[],
  rule: Pick<Rule, "kind" | "value" | "from" | "target">
): Rule[] {
  return [{ enabled: true, note: "", ...rule }, ...without(rules, rule)]
}

export const without = (
  rules: Rule[],
  { kind, value, from }: Pick<Rule, "kind" | "value" | "from">
) =>
  rules.filter((r) => r.kind !== kind || r.value !== value || r.from !== from)

type Change = { change: (rules: Rule[]) => Rule[]; done: string }

/** One after the other and from the newest rules, so quick changes don't undo each other. */
export function useRuleChange() {
  return useMutation({
    scope: { id: "rules" },
    mutationFn: async ({ change }: Change) => {
      const { rules } = await api<Routing>("/routing")
      return api("/rules", "PUT", change(rules))
    },
    onSuccess: (data, { done }) => {
      if (data.warning) toast.warning(data.warning)
      else toast.success(done)
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => askAgain(),
  })
}

const EVERYONE = [
  ["VPN", "Always use the VPN"],
  ["DIRECT", "Always go direct"],
  ["REJECT", "Block"],
]

/** Menu items that send a site one way from now on, with a rule on top of the active config. */
export function useSiteRule(device?: { ip: string; name: string }) {
  const { mutate } = useRuleChange()
  const ip = device?.ip
  const name = device?.name
  return useCallback(
    (host: string) => {
      const site = siteOf(host)
      const item = (label: string, target: string, from: string) => ({
        label,
        disabled: !site,
        run: () =>
          mutate({
            change: (rules) => withRule(rules, { ...site!, from, target }),
            done: `${host}: ${targetName(target)}${from && ` on ${name}`}`,
          }),
      })
      if (!ip) return EVERYONE.map(([to, label]) => item(label, to, ""))
      return [
        item("Block on this device", "REJECT", ip),
        item("Use the VPN on this device", "VPN", ip),
        item("Go direct on this device", "DIRECT", ip),
        item("Block for everyone", "REJECT", ""),
      ]
    },
    [mutate, ip, name]
  )
}

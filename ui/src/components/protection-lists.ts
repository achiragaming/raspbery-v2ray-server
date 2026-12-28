import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"
import { api, client, queries, type DnsList } from "@/lib/api"
import { useQuery } from "@/lib/query"

/** Kept up to date by HaGeZi. */
const list = (name: string) =>
  `https://raw.githubusercontent.com/hagezi/dns-blocklists/main/adblock/${name}.txt`
const LISTS = {
  dangerous: { comment: "Malware and scams", lists: [list("tif.medium")] },
  throwaway: {
    comment: "Throwaway addresses",
    lists: [list("spam-tlds-adblock")],
  },
  spying: {
    comment: "Devices reporting on you",
    lists: [
      "winoffice",
      "apple",
      "samsung",
      "xiaomi",
      "huawei",
      "oppo-realme",
      "vivo",
      "lgwebos",
      "roku",
      "amazon",
    ].map((maker) => list(`native.${maker}`)),
  },
}
export type Lists = keyof typeof LISTS

export const allLists = queries.pihole<{ lists: DnsList[] }>("lists")

/** How many of the protections are on, and how many there are. */
export function useProtected() {
  const devices = useQuery(queries.devices).data
  const { on } = useLists()
  const all = [
    ...Object.values(devices?.protect ?? {}),
    !!devices?.ask_first,
    ...(Object.keys(LISTS) as Lists[]).map(on),
  ]
  return { on: all.filter(Boolean).length, all: all.length }
}

/** Blocklists in Pi-hole that are switched on and off together. */
export function useLists() {
  const query = allLists
  const all = useQuery(query).data?.lists
  const change = useMutation({
    mutationFn: async ({ name, on }: { name: Lists; on: boolean }) => {
      const { comment, lists } = LISTS[name]
      const known = lists.filter((l) => all?.some((a) => a.address === l))
      const added = lists.filter((l) => !known.includes(l))
      const body = { type: "block", comment, groups: [0], enabled: on }
      // Pi-hole writes one change at a time.
      for (const address of known)
        await api(
          `/pihole/lists/${encodeURIComponent(address)}?type=block`,
          "PUT",
          body
        )
      if (on && added.length)
        await api("/pihole/lists?type=block", "POST", {
          ...body,
          address: added,
        })
      await api("/lists-update", "POST")
    },
    onSuccess: (_, { on }) =>
      toast.success(
        on
          ? "Downloading the list, it works in a minute"
          : "Those sites are no longer blocked"
      ),
    onError: (error) => toast.error(error.message),
    onSettled: () => client.invalidateQueries({ queryKey: query.queryKey }),
  })
  return {
    busy: !all || change.isPending,
    on: (name: Lists) =>
      LISTS[name].lists.every((l) =>
        all?.some((a) => a.address === l && a.enabled)
      ),
    set: (name: Lists) => (on: boolean) => change.mutate({ name, on }),
  }
}

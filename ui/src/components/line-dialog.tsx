import { useMutation } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { FormDialog, Labelled, text, TextField } from "@/components/form"
import { SearchIcon } from "@/components/icons"
import { OptionSelect } from "@/components/option-select"
import { Button } from "@/components/ui/button"
import { api, queries, type Action, type Card, type ExtraLine } from "@/lib/api"
import { useQuery } from "@/lib/query"

export const cardLabel = (c: Card) =>
  [
    c.name,
    c.cable
      ? c.speed
        ? c.speed >= 1000
          ? `${c.speed / 1000} Gbps`
          : `${c.speed} Mbps`
        : "connected"
      : "no cable",
  ].join(", ")

/** How big the network is comes from its router. Nobody has to know what the /24 behind an address means. */
function split(line?: { router?: string; address?: string }) {
  const [address = "", size = "24"] = line?.address?.split("/") ?? []
  return { router: line?.router ?? "", address, size }
}

export function LineDialog({
  lines,
  main,
  line,
  save,
  onClose,
}: {
  /** The other lines that are there, besides the main one. */
  lines: ExtraLine[]
  main: { router: string; address?: string }
  line?: ExtraLine
  /** What to send for it, or nothing when it is only kept on the page. */
  save: (next: ExtraLine) => Action | null
  onClose: () => void
}) {
  const cards = useQuery({ ...queries.cards, staleTime: 0 })
  const taken = new Set(
    lines.filter((l) => l.name !== line?.name).map((l) => l.card)
  )
  const free = (cards.data ?? []).filter(
    (c) => !c.main && !c.home && !taken.has(c.name)
  )
  const [picked, setPicked] = useState(line?.card ?? "")
  const card =
    picked || (free.find((c) => c.cable)?.name ?? free[0]?.name ?? "")
  const [found, setFound] = useState(() => split(line))
  const detect = useMutation({
    mutationFn: () =>
      api<{ router: string; address: string }>(`/cards/${card}`, "POST"),
    onSuccess: (there) => setFound(split(there)),
    onError: (e) => toast.error(e.message),
  })
  const { mutate: find } = detect
  const plugged = !line && free.some((c) => c.name === card && c.cable)
  useEffect(() => {
    if (plugged) find()
  }, [plugged, card, find])
  return (
    <FormDialog
      title={line ? `Edit ${line.name}` : "Add internet line"}
      action={line ? "Save" : "Add"}
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        const [address, size = found.size] = found.address.trim().split("/")
        const next = {
          name: text(data, "name"),
          card,
          address: `${address}/${size}`,
          router: found.router.trim(),
        }
        return save(next)
      }}
    >
      <Labelled label="Network card">
        {cards.isPending ? (
          <div className="h-10 w-full animate-pulse rounded-full bg-muted" />
        ) : free.length || line ? (
          <OptionSelect
            label="Network card"
            className="w-full"
            value={card}
            onChange={setPicked}
            options={
              free.length
                ? free.map((c) => ({ value: c.name, label: cardLabel(c) }))
                : [{ value: card, label: card }]
            }
          />
        ) : (
          <p className="flex h-10 items-center text-sm text-muted-foreground">
            {cards.error?.message ?? "No free network card in this machine"}
          </p>
        )}
      </Labelled>
      <TextField
        label="Name"
        name="name"
        required
        maxLength={20}
        defaultValue={line?.name ?? "Second"}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Router"
          name="router"
          required
          placeholder="192.168.1.1"
          value={found.router}
          onChange={(e) => setFound({ ...found, router: e.target.value })}
        />
        <TextField
          label="Clash's address there"
          name="address"
          required
          placeholder="192.168.1.250"
          value={found.address}
          onChange={(e) => setFound({ ...found, address: e.target.value })}
        />
      </div>
      <Button
        type="button"
        variant="secondary"
        disabled={!card || detect.isPending}
        onClick={() => detect.mutate()}
      >
        <SearchIcon />
        {detect.isPending ? "Looking for the router" : "Find router"}
      </Button>
      <p className="text-[13px] text-muted-foreground">
        Clash needs a free address on every router it uses.{" "}
        {main.address && `On the main one it has ${main.address}. `}
        The routers can&apos;t share an address range, so this one can&apos;t be{" "}
        {main.router.replace(/\d+$/, "x")}.
      </p>
    </FormDialog>
  )
}

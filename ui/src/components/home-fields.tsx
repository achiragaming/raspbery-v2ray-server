import { Labelled, TextField } from "@/components/form"
import { cardLabel } from "@/components/line-dialog"
import { OptionSelect } from "@/components/option-select"
import { queries, type Addresses, type Places } from "@/lib/api"
import { useQuery } from "@/lib/query"

const cut = (ip: string) => {
  const at = ip.lastIndexOf(".")
  return [ip.slice(0, Math.max(at, 0)), ip.slice(at + 1)]
}
export const rangeOf = (ip: string) => cut(ip)[0]
export const inRange = (ip: string, range: string) => `${range}.${cut(ip)[1]}`

/** The dashboard only comes along when it is on the devices' card. */
const inNewRange = (p: Places, range: string): Places => ({
  ...p,
  clash: inRange(p.clash, range),
  pihole: inRange(p.pihole, range),
  web: p.home?.card === p.web_card ? inRange(p.web, range) : p.web,
})

/** Which card the devices are on, and the addresses there. `taken` are the cards of other internet lines. */
export function HomeFields({
  addresses: a,
  taken,
  places: p,
  onChange,
}: {
  addresses: Addresses
  taken: string[]
  places: Places
  onChange: (next: Places) => void
}) {
  const cards = useQuery(queries.cards)
  const free = (cards.data ?? []).filter(
    (c) => !c.main && !taken.includes(c.name)
  )
  const own = p.home
  const known = own && !free.some((c) => c.name === own.card) && own.card
  const pick = (card: string) => {
    if (!card) return onChange(a.suggested.shared)
    const { home, ...start } = own ? p : a.suggested.own
    const next = { ...start, home: { ...home!, card } }
    // The dashboard is there already, so its range is the one to use.
    onChange(card === p.web_card ? inNewRange(next, rangeOf(p.web)) : next)
  }
  return (
    <>
      <Labelled label="Network card your devices are on">
        {cards.isPending ? (
          <div className="h-10 w-full animate-pulse rounded-full bg-muted" />
        ) : (
          <OptionSelect
            label="Network card your devices are on"
            className="w-full"
            value={own?.card ?? ""}
            onChange={pick}
            options={[
              { value: "", label: `${a.card}, the same as the router` },
              ...free.map((c) => ({ value: c.name, label: cardLabel(c) })),
              ...(known ? [{ value: known, label: known }] : []),
            ]}
          />
        )}
      </Labelled>
      {own && (
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label="Addresses start with"
            name="range"
            required
            value={rangeOf(p.clash)}
            onChange={(e) => {
              onChange(inNewRange(p, e.target.value))
            }}
          />
          <TextField
            label="Clash's address at the router"
            name="line"
            required
            value={own.line}
            onChange={(e) =>
              onChange({ ...p, home: { ...own, line: e.target.value } })
            }
          />
        </div>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        {(
          [
            ["clash", "Clash", "Gateway"],
            ["pihole", "Pi-hole", "DNS server"],
          ] as const
        ).map(([key, name, hint]) => (
          <TextField
            key={key}
            label={name}
            name={key}
            required
            value={p[key]}
            onChange={(e) => onChange({ ...p, [key]: e.target.value.trim() })}
            hint={hint}
          />
        ))}
      </div>
    </>
  )
}

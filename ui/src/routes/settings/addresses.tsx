import { createFileRoute, Link } from "@tanstack/react-router"
import { useState } from "react"
import { Labelled, TextField } from "@/components/form"
import { inRange, rangeOf } from "@/components/home-fields"
import { cardLabel } from "@/components/line-dialog"
import { OptionSelect } from "@/components/option-select"
import { Load, Page, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Facts } from "@/components/ui/sheet"
import { queries, type Addresses } from "@/lib/api"
import { load } from "@/lib/load"
import { useMove } from "@/lib/move"
import { useQuery } from "@/lib/query"

function Dashboard({ addresses: a }: { addresses: Addresses }) {
  const { now, suggested } = a
  const [card, setCard] = useState(now.web_card)
  const [web, setWeb] = useState(now.web)
  const cards = useQuery(queries.cards)
  const lines = useQuery(queries.lines).data?.lines ?? []
  const move = useMove(a)
  const free = (cards.data ?? []).filter(
    (c) => !lines.some((l) => l.card === c.name)
  )
  const options = free.some((c) => c.name === now.web_card)
    ? free.map((c) => ({ value: c.name, label: cardLabel(c) }))
    : [{ value: now.web_card, label: now.web_card }]
  const pick = (name: string) => {
    setCard(name)
    setWeb(
      name === now.web_card
        ? now.web
        : name === a.card
          ? a.machine
          : name === now.home?.card
            ? (now.home.inner ?? now.web)
            : inRange("0.0.0.3", rangeOf(suggested.own.clash))
    )
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        move.mutate({ ...now, web, web_card: card })
      }}
    >
      <Panel
        title="Dashboard"
        footer={
          <Button
            type="submit"
            disabled={
              (web === now.web && card === now.web_card) || move.isPending
            }
          >
            {move.isPending ? "Changing" : "Save"}
          </Button>
        }
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <Labelled label="Network card">
            {cards.isPending ? (
              <div className="h-10 w-full animate-pulse rounded-full bg-muted" />
            ) : (
              <OptionSelect
                label="Network card"
                className="w-full"
                value={card}
                onChange={pick}
                options={options}
              />
            )}
          </Labelled>
          <TextField
            label="Address"
            name="web"
            required
            value={web}
            onChange={(e) => setWeb(e.target.value.trim())}
            hint={`${a.machine} on ${a.card} always works too`}
          />
        </div>
      </Panel>
    </form>
  )
}

function AddressesPage() {
  const query = useQuery(queries.addresses)
  return (
    <Page title="Addresses">
      <Load query={query}>
        {(a) => (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Dashboard key={JSON.stringify(a.now)} addresses={a} />
            <Panel title="The others">
              <Facts
                rows={[
                  ["Clash", a.now.clash],
                  ["Pi-hole", a.now.pihole],
                  ["Router", a.router],
                  ["Network", a.subnet],
                ]}
              />
              <Button
                variant="secondary"
                className="mt-5"
                nativeButton={false}
                render={<Link to="/common/home" />}
              >
                Home network
              </Button>
            </Panel>
          </div>
        )}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/settings/addresses")({
  loader: load([queries.addresses, queries.lines]),
  component: AddressesPage,
})

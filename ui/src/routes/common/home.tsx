import { createFileRoute } from "@tanstack/react-router"
import { useState } from "react"
import { useConfirm } from "@/components/confirm"
import { DhcpForm } from "@/components/dhcp-form"
import { HomeFields } from "@/components/home-fields"
import { Load, Page, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { queries, type Addresses, type Places } from "@/lib/api"
import { load } from "@/lib/load"
import { useMove } from "@/lib/move"
import { useQuery } from "@/lib/query"

/** What people have to do themselves. */
const after = (a: Addresses, next: Places) =>
  a.now.home?.card === next.home?.card
    ? "Internet stops for about a minute. Devices then have to reconnect to the network to find the new addresses."
    : next.home
      ? `Internet stops for about a minute. Then connect your devices to ${next.home.card}, with a switch or a Wi-Fi access point.`
      : "Internet stops for about a minute. Then connect your devices to the router again, with its own DHCP server off."

function Network({ addresses: a }: { addresses: Addresses }) {
  const confirm = useConfirm()
  const [places, setPlaces] = useState(a.now)
  const lines = useQuery(queries.lines).data?.lines ?? []
  const move = useMove(a)
  const changed = JSON.stringify(places) !== JSON.stringify(a.now)
  const save = async () => {
    if (
      await confirm({
        title: "Change the home network?",
        body: after(a, places),
        action: "Change",
      })
    )
      move.mutate(places)
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Panel
        title="Addresses"
        detail={`${a.subnet} on ${a.now.home?.card ?? a.card}`}
        footer={
          <Button type="submit" disabled={!changed || move.isPending}>
            {move.isPending ? "Changing" : "Save"}
          </Button>
        }
      >
        <div className="grid gap-5">
          <HomeFields
            addresses={a}
            taken={lines.flatMap((l) => l.card ?? [])}
            places={places}
            onChange={setPlaces}
          />
        </div>
      </Panel>
    </form>
  )
}

function HomePage() {
  const addresses = useQuery(queries.addresses)
  const settings = useQuery(queries.settings)
  return (
    <Page title="Home network">
      <Load query={addresses}>
        {(a) => <Network key={JSON.stringify(a.now)} addresses={a} />}
      </Load>
      <Load query={settings}>
        {(s) => <DhcpForm key={JSON.stringify(s.pihole)} settings={s} />}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/common/home")({
  loader: load([queries.addresses, queries.settings, queries.lines]),
  component: HomePage,
})

import { Fact } from "@/components/device-about"
import { Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import type { Overview, Place } from "@/lib/api"

const countries = new Intl.DisplayNames("en", { type: "region" })

function where({ city, country }: Place) {
  const name = /^[A-Z]{2}$/.test(country) ? countries.of(country) : ""
  return [city !== name && city, name].filter(Boolean).join(", ") || "Unknown"
}

/** What websites see of you when you use the VPN. */
export function ExitDetails({ o }: { o: Overview }) {
  const { seen, home } = o.exit
  const same = !!seen && seen.address === home?.address
  return (
    <Panel
      title="Internet exit"
      detail={
        seen && (
          <Badge variant={same ? "destructive" : "secondary"}>
            {same ? "Your address isn't hidden" : "Your address is hidden"}
          </Badge>
        )
      }
      flush
    >
      <dl className="grid grid-cols-1 border-t sm:grid-cols-2 lg:grid-cols-5 lg:[&>*+*]:border-l">
        <Fact label="Websites see">{seen?.address ?? "–"}</Fact>
        <Fact label="Location">{seen ? where(seen) : "–"}</Fact>
        <Fact label="Provider">{seen?.provider || "–"}</Fact>
        <Fact label="VPN server">{o.active ?? "–"}</Fact>
        <Fact label="Your own address">
          {home ? `${home.address} (${where(home)})` : "–"}
        </Fact>
      </dl>
    </Panel>
  )
}

import { createFileRoute } from "@tanstack/react-router"
import { InternalNetwork, internalQueries } from "@/components/internal-network"
import { queries } from "@/lib/api"
import { load } from "@/lib/load"

export const Route = createFileRoute("/pihole/internal")({
  loader: load([
    ...internalQueries,
    queries.pihole("logs/dnsmasq"),
    queries.logs("clash"),
  ]),
  component: () => <InternalNetwork by="pihole" />,
})

import { createFileRoute } from "@tanstack/react-router"
import { Devices } from "@/components/devices"
import { queries } from "@/lib/api"
import { load } from "@/lib/load"

export const Route = createFileRoute("/clash/devices")({
  loader: load([queries.devices, queries.usage(1)]),
  component: Devices,
})

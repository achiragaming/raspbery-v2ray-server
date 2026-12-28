import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"
import { useConfirm } from "@/components/confirm"
import { text, TextField } from "@/components/form"
import { Load, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { api, queries, type Addresses } from "@/lib/api"
import { useQuery } from "@/lib/query"

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

function Form({ addresses: a }: { addresses: Addresses }) {
  const confirm = useConfirm()
  const move = useMutation({
    mutationFn: async (now: Addresses["now"]) => {
      await api("/addresses", "PUT", now)
      // The dashboard starts over. An address of the machine always leads to it.
      await pause(3000)
      const { hostname } = location
      if (hostname === a.now.web && now.web !== a.now.web)
        location.href = location.href.replace(hostname, now.web)
      else location.reload()
      await pause(10_000)
    },
    onError: (error) => toast.error(error.message),
  })
  const save = async (data: FormData) => {
    const now = {
      web: text(data, "web"),
      pihole: text(data, "pihole"),
      clash: text(data, "clash"),
    }
    const inside = now.pihole !== a.now.pihole || now.clash !== a.now.clash
    if (now.web === a.now.web && !inside) return
    if (
      !inside ||
      (await confirm({
        title: "Change the addresses?",
        body: "Internet stops for about a minute. Devices then have to reconnect to the network to find the new addresses.",
        action: "Change",
      }))
    )
      move.mutate(now)
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void save(new FormData(event.currentTarget))
      }}
    >
      <Panel
        title="Addresses"
        detail={`${a.subnet} on ${a.card}`}
        footer={
          <Button type="submit" disabled={move.isPending}>
            {move.isPending ? "Changing" : "Save"}
          </Button>
        }
      >
        <div className="grid gap-5 sm:grid-cols-3">
          <TextField
            label="Dashboard"
            name="web"
            required
            defaultValue={a.now.web}
            hint={`${a.machine} always works too`}
          />
          <TextField
            label="Pi-hole"
            name="pihole"
            required
            defaultValue={a.now.pihole}
          />
          <TextField
            label="Clash"
            name="clash"
            required
            defaultValue={a.now.clash}
          />
        </div>
      </Panel>
    </form>
  )
}

function AddressesPage() {
  const query = useQuery(queries.addresses)
  return <Load query={query}>{(a) => <Form addresses={a} />}</Load>
}

export const Route = createFileRoute("/settings/addresses")({
  loader: load([queries.addresses]),
  component: AddressesPage,
})

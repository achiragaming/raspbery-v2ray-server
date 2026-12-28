import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { AreaField, text, TextField } from "@/components/form"
import { Load, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Settings } from "@/lib/api"

function Form({ settings }: { settings: Settings }) {
  const run = useAction()
  const c = settings.clash
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const clash = {
          dns: text(data, "dns").split(/\s+/).filter(Boolean),
          health_url: text(data, "url"),
          health_interval: Number(data.get("interval")),
          health_timeout: Number(data.get("timeout")),
        }
        run.mutate({
          path: "/settings",
          method: "PUT",
          body: { clash, pihole: settings.pihole },
          done: "Clash settings saved",
        })
      }}
    >
      <Panel
        title="Clash"
        detail={settings.clash_ip}
        footer={
          <Button type="submit" disabled={run.isPending}>
            Save
          </Button>
        }
      >
        <div className="grid max-w-md gap-5">
          <AreaField
            label="DNS servers"
            name="dns"
            rows={3}
            required
            defaultValue={c.dns.join("\n")}
          />
          <TextField
            label="Health check URL"
            name="url"
            type="url"
            required
            defaultValue={c.health_url}
          />
          <div className="grid grid-cols-2 gap-4">
            <TextField
              label="Interval (s)"
              name="interval"
              type="number"
              min={5}
              max={3600}
              required
              defaultValue={c.health_interval}
            />
            <TextField
              label="Timeout (ms)"
              name="timeout"
              type="number"
              min={300}
              max={20000}
              required
              defaultValue={c.health_timeout}
            />
          </div>
        </div>
      </Panel>
    </form>
  )
}

function ClashSettingsPage() {
  return (
    <Load query={useQuery(queries.settings)}>
      {(s) => <Form key={JSON.stringify(s.clash)} settings={s} />}
    </Load>
  )
}

export const Route = createFileRoute("/clash/settings")({
  loader: load([queries.settings]),
  component: ClashSettingsPage,
})

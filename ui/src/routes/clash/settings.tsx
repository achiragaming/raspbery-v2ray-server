import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { text, TextField } from "@/components/form"
import { Load, Page, Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { queries, useAction, type Settings } from "@/lib/api"
import { useQuery } from "@/lib/query"

function Form({ settings }: { settings: Settings }) {
  const run = useAction()
  const c = settings.clash
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const clash = {
          dns: c.dns,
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
        title="Health check"
        detail={settings.clash_ip}
        footer={
          <Button type="submit" disabled={run.isPending}>
            Save
          </Button>
        }
      >
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <TextField
            label="URL"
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
    <Page title="Clash settings">
      <Load query={useQuery(queries.settings)}>
        {(s) => <Form key={JSON.stringify(s.clash)} settings={s} />}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/clash/settings")({
  loader: load([queries.settings]),
  component: ClashSettingsPage,
})

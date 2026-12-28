import { useState } from "react"
import { text, TextField } from "@/components/form"
import { Panel } from "@/components/panel"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useAction, type Settings } from "@/lib/api"

export function DhcpForm({ settings }: { settings: Settings }) {
  const run = useAction()
  const p = settings.pihole
  const [active, setActive] = useState(p.dhcp_active)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const pihole = {
          dhcp_active: active,
          dhcp_start: text(data, "start"),
          dhcp_end: text(data, "end"),
          dhcp_lease: text(data, "lease"),
          dhcp_domain: text(data, "domain"),
        }
        run.mutate({
          path: "/settings",
          method: "PUT",
          body: { clash: settings.clash, pihole },
          done: "DHCP settings saved",
        })
      }}
    >
      <Panel
        title="DHCP server"
        detail={settings.subnet}
        actions={
          <Switch
            aria-label="DHCP server"
            checked={active}
            onCheckedChange={setActive}
          />
        }
        footer={
          <Button type="submit" disabled={run.isPending}>
            Save
          </Button>
        }
      >
        <div className="grid gap-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <TextField
              label="Range start"
              name="start"
              required
              defaultValue={p.dhcp_start}
            />
            <TextField
              label="Range end"
              name="end"
              required
              defaultValue={p.dhcp_end}
            />
            <TextField
              label="Lease time"
              name="lease"
              required
              defaultValue={p.dhcp_lease}
              placeholder="24h"
            />
            <TextField
              label="Domain"
              name="domain"
              required
              defaultValue={p.dhcp_domain}
            />
          </div>
        </div>
      </Panel>
    </form>
  )
}

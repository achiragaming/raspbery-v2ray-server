import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { useConfirm } from "@/components/confirm"
import { AreaField, FormDialog, text, TextField } from "@/components/form"
import { MiniArea } from "@/components/charts"
import { ServerIcon } from "@/components/icons"
import { Dot, Load, Panel } from "@/components/panel"
import { RowMenu } from "@/components/row-menu"
import { Button } from "@/components/ui/button"
import { api, queries, useAction, type Node } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { copy } from "@/lib/copy"
import { mbps, recent } from "@/lib/format"

const SECRETS = ["uuid", "password"]

const OWN_FIELD = ["name", "type", "server", "port", ...SECRETS]
const rest = (node: Node) =>
  Object.fromEntries(
    Object.entries(node).filter(([key]) => !OWN_FIELD.includes(key))
  )

function NodeDialog({ node, onClose }: { node: Node; onClose: () => void }) {
  const secret = SECRETS.find((k) => k in node)
  return (
    <FormDialog
      title={`Edit ${node.name}`}
      action="Save"
      open
      onOpenChange={(open) => !open && onClose()}
      submit={(data) => {
        let other: object
        try {
          other = JSON.parse(text(data, "other"))
        } catch {
          toast.error("The options aren't valid JSON")
          return null
        }
        return {
          path: `/nodes/${encodeURIComponent(node.name)}`,
          method: "PUT",
          body: {
            ...other,
            name: text(data, "name"),
            type: node.type,
            server: text(data, "server"),
            port: Number(data.get("port")),
            ...(secret && { [secret]: text(data, "secret") }),
          },
          done: "Node saved",
        }
      }}
    >
      <TextField
        label="Name"
        name="name"
        required
        maxLength={60}
        defaultValue={node.name}
      />
      <div className="grid grid-cols-[1fr_112px] gap-4">
        <TextField
          label="Server"
          name="server"
          required
          defaultValue={node.server}
        />
        <TextField
          label="Port"
          name="port"
          type="number"
          min={1}
          max={65535}
          required
          defaultValue={node.port}
        />
      </div>
      {secret && (
        <TextField
          label={secret === "uuid" ? "UUID" : "Password"}
          name="secret"
          type="password"
          autoComplete="new-password"
          placeholder="Unchanged"
        />
      )}
      <AreaField
        label="Options (JSON)"
        name="other"
        rows={10}
        defaultValue={JSON.stringify(rest(node), null, 2)}
      />
    </FormDialog>
  )
}

function Nodes() {
  const query = useQuery(queries.routing)
  const proxies = useQuery(queries.proxies)
  const live = useQuery(queries.live).data
  const [editing, setEditing] = useState<Node | null>(null)
  const [speeds, setSpeeds] = useState<Record<string, number>>({})
  const { mutate } = useAction()
  const confirm = useConfirm()
  const speed = useMutation({
    mutationFn: (name: string) =>
      api<{ mbps: number }>(
        `/proxies/${encodeURIComponent(name)}/speed`,
        "POST"
      ),
    onSuccess: ({ mbps }, name) => setSpeeds((s) => ({ ...s, [name]: mbps })),
    onError: (error, name) => toast.error(`${name}: ${error.message}`),
  })
  const copyNodes = async (name?: string) => {
    try {
      const { text } = await api<{ text: string }>(
        name ? `/nodes/${encodeURIComponent(name)}` : "/nodes"
      )
      await copy(text)
    } catch (error) {
      toast.error((error as Error).message)
    }
  }
  const remove = async (name: string) => {
    if (await confirm({ title: `Delete ${name}?`, action: "Delete" }))
      mutate({
        path: `/nodes/${encodeURIComponent(name)}`,
        method: "DELETE",
        done: "Node deleted",
      })
  }
  return (
    <>
      <Panel
        title="Nodes"
        flush
        actions={
          <>
            <Button
              variant="outline"
              disabled={!query.data?.nodes.length}
              onClick={() => copyNodes()}
            >
              Copy all
            </Button>
            <FormDialog
              title="Add nodes"
              action="Add"
              trigger={(open) => <Button onClick={open}>Add nodes</Button>}
              submit={(data) => ({
                path: "/nodes",
                body: { text: String(data.get("nodes")) },
                done: "Nodes added",
              })}
            >
              <AreaField
                label="Links or Clash config"
                name="nodes"
                required
                autoFocus
                rows={8}
                placeholder="vless://, trojan://, ss:// or hysteria2://, one per line"
              />
            </FormDialog>
          </>
        }
      >
        <Load query={query}>
          {(r) => (
            <ul className="divide-y">
              {r.nodes.map((n) => {
                const p = proxies.data?.[n.name]
                const samples = live?.nodes[n.name] ?? []
                const [down, up] = recent(samples)
                return (
                  <li
                    key={n.name}
                    className="flex min-h-18 flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-4 pl-6 text-sm"
                  >
                    <span className="relative grid size-10 shrink-0 place-items-center rounded-xl border bg-background">
                      <ServerIcon className="size-4.5" />
                      <span className="absolute -top-0.5 -right-0.5 flex rounded-full ring-2 ring-card">
                        <Dot ok={p?.alive ?? null} />
                      </span>
                    </span>
                    <div className="grid min-w-40 flex-1 grid-cols-1">
                      <span className="truncate">{n.name}</span>
                      <span className="truncate text-[13px] text-muted-foreground">
                        {n.type}, {n.server}:{n.port}
                      </span>
                    </div>
                    <MiniArea
                      values={samples.map((s) => s[1] + s[2])}
                      label={`Traffic on ${n.name}`}
                      className="h-9 w-28 shrink-0 max-xl:hidden"
                      line={1.25}
                    />
                    <span
                      className="grid w-24 text-right text-[13px] leading-5 tabular-nums max-md:hidden"
                      title="Download and upload now"
                    >
                      <span>{mbps(down).toFixed(1)} Mbps</span>
                      <span className="text-muted-foreground">
                        {mbps(up).toFixed(1)} up
                      </span>
                    </span>
                    <span className="w-16 text-right text-muted-foreground tabular-nums">
                      {p?.delay
                        ? `${p.delay} ms`
                        : p?.alive === false
                          ? "Down"
                          : "–"}
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        mutate({
                          path: `/proxies/${encodeURIComponent(n.name)}/test`,
                        })
                      }
                    >
                      Ping
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-24 max-sm:hidden"
                      title="Downloads up to 25 MB"
                      disabled={speed.isPending}
                      onClick={() => speed.mutate(n.name)}
                    >
                      {speed.isPending && speed.variables === n.name
                        ? "Testing"
                        : speeds[n.name] !== undefined
                          ? `${speeds[n.name].toFixed(1)} Mbps`
                          : "Speed test"}
                    </Button>
                    <RowMenu
                      label={n.name}
                      items={[
                        { label: "Edit", run: () => setEditing(n) },
                        { label: "Copy", run: () => copyNodes(n.name) },
                        {
                          label: "Delete",
                          run: () => remove(n.name),
                          danger: true,
                        },
                      ]}
                    />
                  </li>
                )
              })}
            </ul>
          )}
        </Load>
      </Panel>
      {editing && (
        <NodeDialog node={editing} onClose={() => setEditing(null)} />
      )}
    </>
  )
}

export const Route = createFileRoute("/clash/nodes")({
  loader: load([queries.routing, queries.proxies, queries.live]),
  component: Nodes,
})

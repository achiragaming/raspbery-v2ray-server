import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { useConfirm } from "@/components/confirm"
import { AreaField, FormDialog, text, TextField } from "@/components/form"
import { MiniArea } from "@/components/charts"
import { CopyIcon, PlusIcon, ServerIcon } from "@/components/icons"
import { Dot, Enter, Load, Page, Round } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Facts, Sheet } from "@/components/ui/sheet"
import { Unfold } from "@/components/unfold"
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

const test =
  "grid justify-items-start gap-2 rounded-3xl bg-foreground/[0.04] p-4"
const result = "font-display text-3xl font-semibold tracking-tight"

function Nodes() {
  const query = useQuery(queries.routing)
  const proxies = useQuery(queries.proxies)
  const live = useQuery(queries.live).data
  const overview = useQuery(queries.overview).data
  const [open, setOpen] = useState<string | null>(null)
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
    <Page
      title="Nodes"
      actions={
        <>
          <Button
            variant="secondary"
            disabled={!query.data?.nodes.length}
            onClick={() => copyNodes()}
          >
            <CopyIcon />
            Copy all
          </Button>
          <FormDialog
            title="Add nodes"
            action="Add"
            trigger={(open) => (
              <Button onClick={open}>
                <PlusIcon />
                Add nodes
              </Button>
            )}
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
        {(r) =>
          r.nodes.length > 1 && r.nodes.length <= 6 ? (
            <Unfold
              first={Math.max(
                0,
                r.nodes.findIndex((n) => n.name === overview?.active)
              )}
              folds={r.nodes.map((n) => {
                const p = proxies.data?.[n.name]
                const [down, up] = recent(live?.nodes[n.name])
                return {
                  title: n.name,
                  ok: p?.alive ?? null,
                  art: overview?.active === n.name ? "world" : "server",
                  value: p?.delay
                    ? `${p.delay} ms`
                    : p?.alive === false
                      ? "Down"
                      : "–",
                  facts: [
                    ["Now", `${mbps(down + up).toFixed(1)} Mbps`],
                    [
                      "Used for",
                      overview?.active === n.name
                        ? "Everything"
                        : "Standing by",
                    ],
                    ["Kind", n.type],
                    ["Server", n.server],
                  ],
                  actions: (
                    <>
                      <Button onClick={() => setOpen(n.name)}>Details</Button>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          mutate({
                            path: `/proxies/${encodeURIComponent(n.name)}/test`,
                          })
                        }
                      >
                        Ping again
                      </Button>
                    </>
                  ),
                }
              })}
            />
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
              {r.nodes.map((n) => {
                const p = proxies.data?.[n.name]
                const samples = live?.nodes[n.name] ?? []
                const [down, up] = recent(samples)
                const active = overview?.active === n.name
                return (
                  <li key={n.name}>
                    <button
                      type="button"
                      onClick={() => setOpen(n.name)}
                      className="group/tile relative flex h-60 w-full flex-col overflow-hidden rounded-[1.75rem] border bg-card text-left transition-colors duration-300 outline-none hover:border-foreground/20 focus-visible:border-ring"
                    >
                      <span className="flex w-full items-start justify-between p-5">
                        <Round icon={ServerIcon} on={active} />
                        <Enter />
                      </span>
                      <span className="grid w-full grid-cols-1 gap-0.5 px-5">
                        <span className="flex min-w-0 items-center gap-2">
                          <Dot ok={p?.alive ?? null} live={active} />
                          <span className="truncate font-display text-xl font-semibold tracking-tight">
                            {n.name}
                          </span>
                          {active && <Badge>In use</Badge>}
                        </span>
                        <span className="text-[13px] text-muted-foreground tabular-nums">
                          {[
                            p?.delay
                              ? `${p.delay} ms`
                              : p?.alive === false
                                ? "Down"
                                : "No ping yet",
                            `${mbps(down + up).toFixed(1)} Mbps`,
                          ].join(" · ")}
                        </span>
                      </span>
                      <MiniArea
                        values={samples.map((s) => s[1] + s[2])}
                        label={`Traffic on ${n.name}`}
                        className="mt-auto h-16 w-full"
                      />
                    </button>
                  </li>
                )
              })}
            </ul>
          )
        }
      </Load>
      <Sheet
        item={query.data?.nodes.find((n) => n.name === open)}
        onClose={() => setOpen(null)}
        icon={(n) => (
          <Round icon={ServerIcon} on={overview?.active === n.name} />
        )}
        title={(n) => n.name}
        detail={(n) => `${n.server}:${n.port}`}
        footer={(n) => (
          <>
            <Button onClick={() => setEditing(n)}>Edit</Button>
            <Button variant="secondary" onClick={() => copyNodes(n.name)}>
              Copy
            </Button>
            <Button variant="destructive" onClick={() => void remove(n.name)}>
              Delete
            </Button>
          </>
        )}
      >
        {(n) => {
          const p = proxies.data?.[n.name]
          const [down, up] = recent(live?.nodes[n.name])
          const testing = speed.isPending && speed.variables === n.name
          return (
            <div className="grid gap-4">
              <div className="grid grid-cols-2 gap-3">
                <div className={test}>
                  <span className="text-muted-foreground">Ping</span>
                  <span className={result}>
                    {p?.delay
                      ? `${p.delay} ms`
                      : p?.alive === false
                        ? "Down"
                        : "–"}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      mutate({
                        path: `/proxies/${encodeURIComponent(n.name)}/test`,
                      })
                    }
                  >
                    Ping again
                  </Button>
                </div>
                <div className={test}>
                  <span className="text-muted-foreground">Speed</span>
                  <span className={result}>
                    {speeds[n.name] !== undefined
                      ? `${speeds[n.name].toFixed(1)} Mbps`
                      : "–"}
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    title="Downloads up to 25 MB"
                    disabled={speed.isPending}
                    onClick={() => speed.mutate(n.name)}
                  >
                    {testing ? "Testing" : "Test speed"}
                  </Button>
                </div>
              </div>
              <Facts
                rows={[
                  ["Download now", `${mbps(down).toFixed(1)} Mbps`],
                  ["Upload now", `${mbps(up).toFixed(1)} Mbps`],
                  ["Kind", n.type],
                  ["Server", n.server],
                  ["Port", n.port],
                ]}
              />
            </div>
          )
        }}
      </Sheet>
      {editing && (
        <NodeDialog node={editing} onClose={() => setEditing(null)} />
      )}
    </Page>
  )
}

export const Route = createFileRoute("/clash/nodes")({
  loader: load([
    queries.routing,
    queries.proxies,
    queries.live,
    queries.overview,
  ]),
  component: Nodes,
})

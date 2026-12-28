import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useQuery } from "@tanstack/react-query"
import { useRef } from "react"
import { useConfirm } from "@/components/confirm"
import { Blank, Load, Panel } from "@/components/panel"
import { Button, buttonVariants } from "@/components/ui/button"
import { queries, useAction } from "@/lib/api"

function Backups() {
  const query = useQuery(queries.backups)
  const file = useRef<HTMLInputElement>(null)
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const restore = async (id: number) => {
    const when = new Date(id).toLocaleString()
    if (
      await confirm({
        title: `Go back to ${when}?`,
        body: "Restores configs, devices, Clash and DHCP settings.",
        action: "Restore",
      })
    )
      mutate({ path: `/backups/${id}`, done: "Restored" })
  }
  const upload = async (picked: File) => {
    if (
      !(await confirm({
        title: "Import this Pi-hole backup?",
        body: "This replaces all lists, domains, groups and settings in Pi-hole.",
        action: "Import",
      }))
    )
      return
    const body = new FormData()
    body.append("file", picked)
    mutate({
      path: "/pihole/teleporter",
      body,
      done: "Pi-hole backup imported",
    })
  }
  return (
    <>
      <Panel
        title="Teleporter"
        actions={
          <>
            <a
              href="/api/pihole/teleporter"
              download
              className={buttonVariants({ variant: "outline" })}
            >
              Export
            </a>
            <Button
              variant="outline"
              disabled={isPending}
              onClick={() => file.current?.click()}
            >
              Import
            </Button>
            <input
              ref={file}
              type="file"
              accept=".zip,.tar.gz"
              className="hidden"
              aria-label="Pi-hole backup file"
              onChange={(e) => {
                const picked = e.target.files?.[0]
                e.target.value = ""
                if (picked) upload(picked)
              }}
            />
          </>
        }
      />
      <Panel title="Dashboard history" flush>
        <Load query={query}>
          {(ids) =>
            ids.length === 0 ? (
              <Blank>No changes yet</Blank>
            ) : (
              <ul className="divide-y">
                {ids.map((id) => (
                  <li
                    key={id}
                    className="flex h-12 items-center justify-between gap-4 px-6 text-sm"
                  >
                    <time className="tabular-nums">
                      {new Date(id).toLocaleString()}
                    </time>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      onClick={() => restore(id)}
                    >
                      Restore
                    </Button>
                  </li>
                ))}
              </ul>
            )
          }
        </Load>
      </Panel>
    </>
  )
}

export const Route = createFileRoute("/settings/backups")({
  loader: load([queries.backups]),
  component: Backups,
})

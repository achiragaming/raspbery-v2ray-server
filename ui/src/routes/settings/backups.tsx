import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/lib/load"
import { useRef } from "react"
import { useConfirm } from "@/components/confirm"
import { DownloadIcon, UploadIcon } from "@/components/icons"
import { Blank, Item, Load, Page, Panel } from "@/components/panel"
import { Button, buttonVariants } from "@/components/ui/button"
import { queries, useAction } from "@/lib/api"
import { useQuery } from "@/lib/query"

function History({
  title,
  text,
  ids,
  busy,
  onRestore,
}: {
  title: string
  text: string
  ids: number[]
  busy: boolean
  onRestore: (id: number) => void
}) {
  return (
    <Panel title={title} flush>
      <p className="px-6 pb-4 text-[13px] text-muted-foreground">{text}</p>
      {ids.length === 0 ? (
        <Blank>None yet</Blank>
      ) : (
        <ul className="divide-y">
          {ids.map((id) => (
            <Item
              key={id}
              title={new Date(id).toLocaleString([], {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
              text={new Date(id).toLocaleTimeString()}
            >
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => onRestore(id)}
              >
                Restore
              </Button>
            </Item>
          ))}
        </ul>
      )}
    </Panel>
  )
}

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
  const restorePihole = async (id: number) => {
    if (
      await confirm({
        title: `Go back to ${new Date(id).toLocaleString()}?`,
        body: "Replaces all lists, domains, groups and settings in Pi-hole.",
        action: "Restore",
      })
    )
      mutate({ path: `/backups/pihole/${id}`, done: "Restored" })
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
    <Page
      title="Backups"
      actions={
        <>
          <a
            href="/api/pihole/teleporter"
            download
            className={buttonVariants({ variant: "secondary" })}
          >
            <DownloadIcon />
            Export Pi-hole
          </a>
          <Button
            variant="secondary"
            disabled={isPending}
            onClick={() => file.current?.click()}
          >
            <UploadIcon />
            Import Pi-hole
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
    >
      <Load query={query}>
        {(all) => (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <History
              title="Dashboard"
              text="Saved before every change, the last 30 are kept."
              ids={all.dashboard}
              busy={isPending}
              onRestore={(id) => void restore(id)}
            />
            <History
              title="Pi-hole"
              text="Saved once a day, the last 7 are kept."
              ids={all.pihole}
              busy={isPending}
              onRestore={(id) => void restorePihole(id)}
            />
          </div>
        )}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/settings/backups")({
  loader: load([queries.backups]),
  component: Backups,
})

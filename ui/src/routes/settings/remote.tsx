import { createFileRoute, Link } from "@tanstack/react-router"
import { useState } from "react"
import { toast } from "sonner"
import { Choices } from "@/components/choices"
import { useConfirm } from "@/components/confirm"
import { AreaField, text, TextField } from "@/components/form"
import {
  ArrowUpRightIcon,
  CopyIcon,
  GlobeIcon,
  Loader2Icon,
  TriangleAlertIcon,
  ZapIcon,
} from "@/components/icons"
import { Load, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { queries, useAction, type Tunnel } from "@/lib/api"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

const CLOUDFLARE =
  "https://one.dash.cloudflare.com/?to=/:account/networks/tunnels"

/** Browsers offer the clipboard only on secure pages, and at home this isn't one. */
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const field = document.createElement("textarea")
    field.value = value
    document.body.append(field)
    field.select()
    document.execCommand("copy")
    field.remove()
  }
  toast.success("Copied")
}

function Steps({ target }: { target: string }) {
  return (
    <ol className="grid list-decimal gap-2 pl-5 text-sm text-pretty marker:text-muted-foreground">
      <li>
        Open{" "}
        <a
          href={CLOUDFLARE}
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4"
        >
          Tunnels on Cloudflare
        </a>{" "}
        and create one of the type Cloudflared.
      </li>
      <li>Copy the install command it shows, and paste it below.</li>
      <li>
        Give the tunnel an address on your domain, with type HTTP and URL{" "}
        <button
          type="button"
          onClick={() => copy(target)}
          className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {target}
        </button>
      </li>
    </ol>
  )
}

function TurnOn({ tunnel }: { tunnel: Tunnel }) {
  const [way, setWay] = useState<"quick" | "own">("quick")
  const { mutate, isPending } = useAction()
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        mutate({
          path: "/tunnel",
          method: "PUT",
          body: {
            on: true,
            token: way === "own" ? text(data, "token") : "",
            password: String(data.get("password") ?? ""),
          },
        })
      }}
    >
      <Panel
        title="Remote access"
        detail={<Badge variant="secondary">Off</Badge>}
        footer={
          tunnel.password ? (
            <Button type="submit" disabled={isPending}>
              Turn on
            </Button>
          ) : (
            <Link to="/settings" className={buttonVariants()}>
              Set a password
            </Link>
          )
        }
      >
        <div className="grid gap-6">
          <p className="text-sm text-pretty text-muted-foreground">
            Open this dashboard from anywhere, through Cloudflare. No port is
            opened on your router.
          </p>
          <Choices
            label="Address"
            value={way}
            onChange={setWay}
            options={[
              {
                value: "quick",
                icon: ZapIcon,
                title: "Quick link",
                text: "No account needed. The address changes with every restart.",
              },
              {
                value: "own",
                icon: GlobeIcon,
                title: "Your own domain",
                text: "The address stays the same. Needs a domain on a free Cloudflare account.",
              },
            ]}
          />
          {way === "own" && (
            <>
              <Steps target={tunnel.target} />
              <AreaField
                label="Command from Cloudflare"
                name="token"
                required
                rows={3}
                placeholder="cloudflared service install eyJ..."
              />
            </>
          )}
          {tunnel.password ? (
            <div className="max-w-sm">
              <TextField
                label="Dashboard password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
              />
            </div>
          ) : (
            <p className="text-sm">
              The dashboard has no password. It needs one before it can be
              opened from outside.
            </p>
          )}
        </div>
      </Panel>
    </form>
  )
}

function TurnedOn({ tunnel: t }: { tunnel: Tunnel }) {
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const off = async () => {
    const here = t.address === location.origin
    if (
      await confirm({
        title: "Turn off remote access?",
        body: here
          ? "You are using it right now. You can turn it on again only at home."
          : undefined,
        action: "Turn off",
      })
    )
      mutate({
        path: "/tunnel",
        method: "PUT",
        body: { on: false },
        done: "Remote access is off",
      })
  }
  const live = t.connected && t.address
  return (
    <Panel
      title="Remote access"
      detail={
        <Badge variant={live ? "default" : "secondary"}>
          {live ? "On" : "Connecting"}
        </Badge>
      }
      footer={
        <Button variant="outline" disabled={isPending} onClick={off}>
          Turn off
        </Button>
      }
    >
      <div className="grid gap-4">
        <div className="flex min-h-16 flex-wrap items-center gap-3 rounded-xl border bg-background px-4 py-3">
          {t.address ? (
            <>
              <span className="min-w-0 flex-1 basis-60 truncate font-mono text-sm">
                {t.address.replace("https://", "")}
              </span>
              <Button variant="outline" onClick={() => copy(t.address!)}>
                <CopyIcon />
                Copy
              </Button>
              <a
                href={t.address}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants()}
              >
                <ArrowUpRightIcon />
                Open
              </a>
            </>
          ) : (
            <span className="flex items-center gap-3 text-sm text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" />
              Getting an address
            </span>
          )}
        </div>
        {t.problem && (
          <p className="flex items-start gap-2 text-sm text-destructive">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
            {t.problem}
          </p>
        )}
        <p className="text-[13px] text-pretty text-muted-foreground">
          {t.own
            ? "Sign-ins from outside are listed under Events on the overview."
            : "The address changes with every restart. Sign-ins from outside are listed under Events on the overview."}
        </p>
      </div>
    </Panel>
  )
}

function Remote() {
  const query = useQuery(queries.tunnel)
  return (
    <Load query={query}>
      {(t) => (t.on ? <TurnedOn tunnel={t} /> : <TurnOn tunnel={t} />)}
    </Load>
  )
}

export const Route = createFileRoute("/settings/remote")({
  loader: load([queries.tunnel]),
  component: Remote,
})

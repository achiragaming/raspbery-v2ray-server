import { createFileRoute, Link } from "@tanstack/react-router"
import { Fragment, useState } from "react"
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
import { Load, Page, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { queries, useAction, type Tunnel } from "@/lib/api"
import { copy } from "@/lib/copy"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"
import { cn } from "@/lib/utils"

const CLOUDFLARE = "https://dash.cloudflare.com/?to=/:account/tunnels"

const list =
  "grid list-decimal gap-2 pl-5 text-sm text-pretty marker:text-muted-foreground"

function TunnelsLink() {
  return (
    <a
      href={CLOUDFLARE}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-4"
    >
      Tunnels on Cloudflare
    </a>
  )
}

function MakeTunnel() {
  return (
    <section className="grid gap-3">
      <h3 className="text-sm font-medium">1. Make a tunnel</h3>
      <ol className={list}>
        <li>
          Open <TunnelsLink /> and press <b>Create a tunnel</b>.
        </li>
        <li>
          Type any name, like <b>home</b>, and press <b>Create Tunnel</b>.
        </li>
        <li>
          Pick any system. Copy the command under <b>Install and Run</b>. You
          don't have to run it anywhere.
        </li>
        <li>Paste it below, type your dashboard password and turn it on.</li>
      </ol>
    </section>
  )
}

/** The form on Cloudflare's website, field by field. */
function AddAddress({ target, title }: { target: string; title: string }) {
  const url = `http://${target}`
  const fields = [
    ["Subdomain", "Any word you like, for example home"],
    ["Domain", "Pick your domain from the list"],
    ["Path", "Leave it empty"],
  ]
  return (
    <section className="grid gap-3">
      <h3 className="text-sm font-medium">{title}</h3>
      <ol className={list}>
        <li>
          Open <TunnelsLink /> and click your tunnel.
        </li>
        <li>
          Go to <b>Routes</b>, press <b>Add route</b> and pick{" "}
          <b>Published application</b>.
        </li>
        <li>Fill it in like this:</li>
      </ol>
      <dl className="grid gap-x-6 gap-y-1 rounded-3xl bg-foreground/[0.04] px-4 py-3 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-y-3">
        {fields.map(([name, value]) => (
          <Fragment key={name}>
            <dt className="font-medium">{name}</dt>
            <dd className="text-muted-foreground max-sm:mb-2">{value}</dd>
          </Fragment>
        ))}
        <dt className="font-medium">Service URL</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 font-mono text-[13px] break-all">{url}</code>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => copy(url)}
          >
            <CopyIcon />
            Copy
          </Button>
        </dd>
      </dl>
      <ol start={4} className={list}>
        <li>
          Check that the Service URL starts with <b>http</b>, not <b>https</b>.
        </li>
        <li>
          Press <b>Add route</b>. Your address shows up on this page by itself.
        </li>
      </ol>
    </section>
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
        title="Open it from anywhere"
        detail={<Badge variant="secondary">Off</Badge>}
        footer={
          tunnel.password ? (
            <Button type="submit" disabled={isPending}>
              Turn on
            </Button>
          ) : (
            <Link to="/settings/passwords" className={buttonVariants()}>
              Set a password
            </Link>
          )
        }
      >
        <div className="grid gap-6">
          <p className="text-sm text-pretty text-muted-foreground">
            It goes through Cloudflare, so no port is opened on your router.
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
              <MakeTunnel />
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
          {way === "own" && (
            <AddAddress
              target={tunnel.target}
              title="2. After turning it on, give it an address"
            />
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
  // Only Cloudflare's website can go on from here.
  const waiting = t.own && t.connected && !t.address
  return (
    <Panel
      title="Your address"
      detail={
        <Badge variant={live ? "default" : "secondary"}>
          {live ? "On" : waiting ? "One step left" : "Connecting"}
        </Badge>
      }
      footer={
        <Button variant="secondary" disabled={isPending} onClick={off}>
          Turn off
        </Button>
      }
    >
      <div className="grid gap-4">
        {waiting ? (
          <AddAddress
            target={t.target}
            title="The tunnel is connected. Now give it an address"
          />
        ) : (
          <div className="flex min-h-16 flex-wrap items-center gap-3 rounded-3xl bg-foreground/[0.04] px-4 py-3">
            {t.address ? (
              <>
                <span className="min-w-0 flex-1 basis-60 truncate font-mono text-sm">
                  {t.address.replace("https://", "")}
                </span>
                <Button variant="secondary" onClick={() => copy(t.address!)}>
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
        )}
        {t.problem && (
          <p
            className={cn(
              "flex items-start gap-2 text-sm",
              waiting ? "text-muted-foreground" : "text-destructive"
            )}
          >
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
            {t.problem}
          </p>
        )}
        <p className="text-[13px] text-pretty text-muted-foreground">
          {t.own
            ? "Sign-ins from outside are listed under the bell."
            : "The address changes with every restart. Sign-ins from outside are listed under the bell."}
        </p>
      </div>
    </Panel>
  )
}

function Remote() {
  const query = useQuery(queries.tunnel)
  return (
    <Page title="Remote access">
      <Load query={query}>
        {(t) => (t.on ? <TurnedOn tunnel={t} /> : <TurnOn tunnel={t} />)}
      </Load>
    </Page>
  )
}

export const Route = createFileRoute("/settings/remote")({
  loader: load([queries.tunnel]),
  component: Remote,
})

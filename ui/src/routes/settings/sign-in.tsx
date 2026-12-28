import { useMutation } from "@tanstack/react-query"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { encode } from "uqr"
import { useConfirm } from "@/components/confirm"
import { FormDialog, text, TextField } from "@/components/form"
import { CopyIcon, MonitorSmartphoneIcon } from "@/components/icons"
import { Load, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { api, client, queries, useAction, type TwoFactor } from "@/lib/api"
import { copy } from "@/lib/copy"
import { ago, day } from "@/lib/format"
import { load } from "@/lib/load"
import { useQuery } from "@/lib/query"

type Offer = { secret: string; link: string }

function QrCode({ value }: { value: string }) {
  const { data, size } = encode(value, { border: 2 })
  const path = data
    .flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")))
    .join("")
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code"
      shapeRendering="crispEdges"
      className="size-48 shrink-0 rounded-xl border bg-white text-black"
    >
      <path d={path} fill="currentColor" />
    </svg>
  )
}

const onSubmit =
  (run: (data: FormData) => void) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    run(new FormData(event.currentTarget))
  }

function RecoveryCodes({
  codes,
  onDone,
}: {
  codes: string[]
  onDone: () => void
}) {
  return (
    <Panel
      title="Recovery codes"
      footer={
        <>
          <Button variant="outline" onClick={() => copy(codes.join("\n"))}>
            <CopyIcon />
            Copy
          </Button>
          <Button onClick={onDone}>I saved them</Button>
        </>
      }
    >
      <div className="grid gap-5">
        <p className="text-sm text-pretty text-muted-foreground">
          Each one signs you in once if you lose your phone. They are shown only
          now, so keep them somewhere other than your phone.
        </p>
        <ul className="grid max-w-md grid-cols-2 gap-x-8 gap-y-2 font-mono text-sm">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
      </div>
    </Panel>
  )
}

function TurnOn({
  hasPassword,
  onCodes,
}: {
  hasPassword: boolean
  onCodes: (codes: string[]) => void
}) {
  const [offer, setOffer] = useState<Offer | null>(null)
  const failed = (error: Error) => void toast.error(error.message)
  const start = useMutation({
    mutationFn: (password: string) =>
      api<Offer>("/two-factor", "POST", { password }),
    onSuccess: setOffer,
    onError: failed,
  })
  const finish = useMutation({
    mutationFn: (code: string) =>
      api<{ recovery: string[] }>("/two-factor", "PUT", { code }),
    onSuccess: ({ recovery }) => {
      onCodes(recovery)
      void client.invalidateQueries({ queryKey: queries.twoFactor.queryKey })
    },
    onError: failed,
  })
  if (offer)
    return (
      <form onSubmit={onSubmit((data) => finish.mutate(text(data, "code")))}>
        <Panel
          title="Two-step sign-in"
          footer={
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOffer(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={finish.isPending}>
                Turn on
              </Button>
            </>
          }
        >
          <div className="flex flex-wrap items-start gap-6">
            <QrCode value={offer.link} />
            <div className="grid max-w-sm min-w-0 flex-1 basis-64 gap-5">
              <p className="text-sm text-pretty">
                Scan this with an authenticator app, such as Aegis, Google
                Authenticator or Proton Pass. Then type the code it shows.
              </p>
              <button
                type="button"
                onClick={() => copy(offer.secret)}
                className="rounded-lg bg-muted px-3 py-2 text-left font-mono text-[13px] break-all outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                title="Copy"
              >
                {offer.secret}
              </button>
              <TextField
                label="Code"
                name="code"
                required
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
              />
            </div>
          </div>
        </Panel>
      </form>
    )
  return (
    <form
      onSubmit={onSubmit((data) =>
        start.mutate(String(data.get("password") ?? ""))
      )}
    >
      <Panel
        title="Two-step sign-in"
        detail={<Badge variant="secondary">Off</Badge>}
        footer={
          hasPassword ? (
            <Button type="submit" disabled={start.isPending}>
              Set up
            </Button>
          ) : (
            <Link to="/settings" className={buttonVariants()}>
              Set a password
            </Link>
          )
        }
      >
        <div className="grid gap-5">
          <p className="text-sm text-pretty text-muted-foreground">
            Signing in also takes a code from your phone, so a stolen password
            isn't enough.
          </p>
          {hasPassword && (
            <div className="max-w-sm">
              <TextField
                label="Dashboard password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
              />
            </div>
          )}
        </div>
      </Panel>
    </form>
  )
}

function TurnedOn({ left }: { left: number }) {
  return (
    <Panel
      title="Two-step sign-in"
      detail={<Badge>On</Badge>}
      footer={
        <FormDialog
          title="Turn off two-step sign-in"
          action="Turn off"
          trigger={(open) => (
            <Button variant="outline" onClick={open}>
              Turn off
            </Button>
          )}
          submit={(data) => ({
            path: "/two-factor",
            method: "DELETE",
            body: {
              password: String(data.get("password") ?? ""),
              code: text(data, "code"),
            },
            done: "Two-step sign-in is off",
          })}
        >
          <TextField
            label="Dashboard password"
            name="password"
            type="password"
            required
            autoFocus
            autoComplete="current-password"
          />
          <TextField
            label="Code from your phone, or a recovery code"
            name="code"
            required
            autoComplete="one-time-code"
          />
        </FormDialog>
      }
    >
      <p className="text-sm text-pretty text-muted-foreground">
        {left} {left === 1 ? "recovery code" : "recovery codes"} left.
        {left < 3 && " For new ones, turn it off and on again."}
      </p>
    </Panel>
  )
}

function SecondStep({ state }: { state: TwoFactor }) {
  const [codes, setCodes] = useState<string[] | null>(null)
  if (codes)
    return <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
  if (state.on) return <TurnedOn left={state.recovery ?? 0} />
  return <TurnOn hasPassword={state.password} onCodes={setCodes} />
}

function Browsers() {
  const query = useQuery(queries.sessions)
  const { mutate, isPending } = useAction()
  const confirm = useConfirm()
  const others = async () => {
    if (
      await confirm({
        title: "Sign out every other browser?",
        body: "They need the password to get back in.",
        action: "Sign them out",
      })
    )
      mutate({
        path: "/sessions",
        method: "DELETE",
        done: "Only this browser is signed in",
      })
  }
  return (
    <Load query={query}>
      {(sessions) =>
        sessions.length > 0 && (
          <Panel
            title="Signed-in browsers"
            detail={sessions.length}
            actions={
              sessions.length > 1 && (
                <Button
                  variant="outline"
                  disabled={isPending}
                  onClick={() => void others()}
                >
                  Sign out the others
                </Button>
              )
            }
            flush
          >
            <ul className="divide-y border-t">
              {sessions.map((s) => (
                <li
                  key={s.id}
                  className="flex min-h-16 items-center gap-4 px-6 py-3"
                >
                  <MonitorSmartphoneIcon className="size-5 shrink-0" />
                  <span className="grid min-w-0 flex-1 gap-0.5 text-sm">
                    <span className="truncate font-medium">
                      {s.browser || "Signed in before this update"}
                    </span>
                    <span className="truncate text-[13px] text-muted-foreground">
                      {[
                        s.from ?? (s.browser && "At home"),
                        s.since > 0 && `since ${day(s.since)}`,
                        !s.this && s.seen > 0 && `last used ${ago(s.seen)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {s.this ? (
                    <Badge variant="secondary">This one</Badge>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isPending}
                      onClick={() =>
                        mutate({
                          path: `/sessions/${s.id}`,
                          method: "DELETE",
                          done: "Signed out",
                        })
                      }
                    >
                      Sign out
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )
      }
    </Load>
  )
}

function SignInSettings() {
  const query = useQuery(queries.twoFactor)
  return (
    <>
      <Load query={query}>{(state) => <SecondStep state={state} />}</Load>
      <Browsers />
    </>
  )
}

export const Route = createFileRoute("/settings/sign-in")({
  loader: load([queries.twoFactor, queries.sessions]),
  component: SignInSettings,
})

import { createFileRoute } from "@tanstack/react-router"
import { useRef, useState } from "react"
import { useConfirm } from "@/components/confirm"
import { text, TextField } from "@/components/form"
import { Page, Panel } from "@/components/panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { api, client, queries, useAction, type Me } from "@/lib/api"
import { useQuery } from "@/lib/query"
import { toast } from "sonner"

function Login() {
  const open = useQuery(queries.me).data?.open ?? false
  const run = useAction()
  const confirm = useConfirm()
  const form = useRef<HTMLFormElement>(null)
  const change = (password: string) =>
    run.mutate(
      {
        path: "/password",
        body: { old: text(new FormData(form.current!), "old"), password },
        done: password ? "Password saved" : "Password removed",
      },
      {
        onSuccess: () => {
          form.current?.reset()
          client.setQueryData<Me>(["me"], {
            setup: false,
            signed_in: true,
            open: !password,
            installed: true,
          })
        },
      }
    )
  const remove = async () => {
    if (!form.current!.old.reportValidity()) return
    if (
      await confirm({
        title: "Remove the password?",
        body: "Anyone on your network will be able to change these settings.",
        action: "Remove",
      })
    )
      change("")
  }
  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault()
        change(text(new FormData(event.currentTarget), "password"))
      }}
    >
      <Panel
        title="Dashboard"
        detail={open ? <Badge variant="secondary">Off</Badge> : undefined}
        footer={
          <>
            {!open && (
              <Button
                type="button"
                variant="secondary"
                disabled={run.isPending}
                onClick={remove}
              >
                Remove
              </Button>
            )}
            <Button type="submit" disabled={run.isPending}>
              {open ? "Set password" : "Change password"}
            </Button>
          </>
        }
      >
        <div className="grid gap-5">
          {!open && (
            <TextField
              label="Current password"
              name="old"
              type="password"
              required
              autoComplete="current-password"
            />
          )}
          <TextField
            label="New password"
            name="password"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
          />
        </div>
      </Panel>
    </form>
  )
}

function ServicePassword({ name, path }: { name: string; path: string }) {
  const run = useAction()
  const [current, setCurrent] = useState<string | null>(null)
  const show = () =>
    api<{ password: string }>(path)
      .then((r) => setCurrent(r.password))
      .catch((e: Error) => toast.error(e.message))
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        const form = event.currentTarget
        run.mutate(
          {
            path,
            body: { password: text(new FormData(form), path) },
            done: `${name} password changed`,
          },
          {
            onSuccess: () => {
              form.reset()
              setCurrent(null)
            },
          }
        )
      }}
    >
      <Panel
        title={name}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              className="w-28"
              onClick={() => (current ? setCurrent(null) : show())}
            >
              {current ? "Hide" : "Show current"}
            </Button>
            <Button type="submit" className="w-36" disabled={run.isPending}>
              {run.isPending ? "Changing" : "Change password"}
            </Button>
          </>
        }
      >
        <div className="grid gap-5">
          <TextField
            label="Current password"
            name={`${path}-current`}
            readOnly
            tabIndex={-1}
            className="font-mono"
            value={current ?? "••••••••••••"}
          />
          <TextField
            label="New password"
            name={path}
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
          />
        </div>
      </Panel>
    </form>
  )
}

function Account() {
  return (
    <Page title="Passwords">
      <div className="grid items-start gap-5 lg:grid-cols-3">
        <Login />
        <ServicePassword name="Clash" path="/clash-password" />
        <ServicePassword name="Pi-hole" path="/pihole-password" />
      </div>
    </Page>
  )
}

export const Route = createFileRoute("/settings/passwords")({
  component: Account,
})

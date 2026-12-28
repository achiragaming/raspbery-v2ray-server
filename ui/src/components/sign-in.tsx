import { useMutation } from "@tanstack/react-query"
import { useState } from "react"
import { Doorstep } from "@/components/doorstep"
import { TextField, text } from "@/components/form"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { api, client, type Me } from "@/lib/api"

export function SignIn({ setup }: { setup: boolean }) {
  const [asksCode, setAsksCode] = useState(false)
  const enter = useMutation({
    mutationFn: async (data: FormData) => {
      const password = text(data, "password")
      if (setup && password !== text(data, "again"))
        throw new Error("The passwords don't match")
      return api<{ code?: boolean }>(setup ? "/setup" : "/login", "POST", {
        code: text(data, "code"),
        password,
      })
    },
    onSuccess: ({ code }) => {
      if (code) return setAsksCode(true)
      client.setQueryData<Me>(
        ["me"],
        (me) => me && { ...me, setup: false, signed_in: true }
      )
    },
  })
  return (
    <Doorstep>
      <form
        className="grid w-[min(360px,calc(100vw-2rem))] gap-5"
        onSubmit={(event) => {
          event.preventDefault()
          enter.mutate(new FormData(event.currentTarget))
        }}
      >
        <h1 className="pb-2 font-display text-4xl font-semibold tracking-tight">
          {setup ? "Create your login" : "Welcome home"}
        </h1>
        {setup && (
          <TextField
            label="Setup code"
            name="code"
            required
            autoFocus
            hint={
              <>
                Printed by{" "}
                <code className="font-mono text-xs">
                  docker logs gateway-dashboard
                </code>
              </>
            }
          />
        )}
        <TextField
          label="Password"
          name="password"
          type="password"
          required
          minLength={setup ? 8 : undefined}
          autoFocus={!setup}
          autoComplete={setup ? "new-password" : "current-password"}
        />
        {asksCode && (
          <TextField
            label="Code"
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            hint="From your authenticator app, or a recovery code."
          />
        )}
        {setup && (
          <TextField
            label="Repeat password"
            name="again"
            type="password"
            required
            autoComplete="new-password"
          />
        )}
        {enter.error && <FieldError>{enter.error.message}</FieldError>}
        <Button type="submit" size="lg" disabled={enter.isPending}>
          {setup ? "Create login" : "Sign in"}
        </Button>
      </form>
    </Doorstep>
  )
}

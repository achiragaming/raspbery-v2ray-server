import { useState, type ComponentProps, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useAction, type Action } from "@/lib/api"

export const text = (data: FormData, name: string) =>
  String(data.get(name) ?? "").trim()

export function TextField({
  label,
  hint,
  ...props
}: { label: string; hint?: ReactNode } & ComponentProps<typeof Input>) {
  return (
    <Field>
      <FieldLabel htmlFor={props.name}>{label}</FieldLabel>
      <Input id={props.name} autoComplete="off" spellCheck={false} {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}

export function AreaField({
  label,
  hint,
  ...props
}: { label: string; hint?: ReactNode } & ComponentProps<typeof Textarea>) {
  return (
    <Field>
      <FieldLabel htmlFor={props.name}>{label}</FieldLabel>
      <Textarea
        id={props.name}
        spellCheck={false}
        className="max-h-72 font-mono text-[13px]"
        {...props}
      />
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}

export function Labelled({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      {children}
    </Field>
  )
}

/** Opens from its trigger, and closes once the server took the change. Children start fresh each time. */
export function FormDialog({
  title,
  action,
  trigger,
  open: controlled,
  onOpenChange,
  submit,
  children,
}: {
  title: string
  action: string
  trigger?: (open: () => void) => ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
  submit: (data: FormData) => Action | null
  children: ReactNode
}) {
  const [own, setOwn] = useState(false)
  const run = useAction()
  const setOpen = onOpenChange ?? setOwn
  return (
    <>
      {trigger?.(() => setOpen(true))}
      <Dialog open={controlled ?? own} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <form
            className="grid gap-5"
            onSubmit={(event) => {
              event.preventDefault()
              const change = submit(new FormData(event.currentTarget))
              if (change)
                run.mutate(change, { onSuccess: () => setOpen(false) })
            }}
          >
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
            </DialogHeader>
            {children}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={run.isPending}>
                {action}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

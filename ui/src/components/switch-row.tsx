import type { ReactNode } from "react"
import type { Icon } from "@/components/icons"
import { Switch } from "@/components/ui/switch"

export function SwitchRow({
  icon: Icon,
  title,
  text,
  on,
  busy,
  onChange,
}: {
  icon: Icon
  title: string
  text: ReactNode
  on: boolean
  busy: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <li>
      <label className="flex items-center gap-4 px-6 py-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border bg-background">
          <Icon className="size-5" />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-sm font-medium">{title}</span>
          <span className="text-[13px] text-pretty text-muted-foreground">
            {text}
          </span>
        </span>
        <Switch
          aria-label={title}
          checked={on}
          disabled={busy}
          onCheckedChange={onChange}
        />
      </label>
    </li>
  )
}
